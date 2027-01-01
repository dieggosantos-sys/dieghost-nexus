import { initializeApp, getApps } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { buildInvitationAcceptance } from "./invitation-core.js";
import { validateCampaignFileAccess } from "./campaign-files-core.js";
import {
  calculateRatingAggregate,
  validateCommunityRatingInput
} from "./community-core.js";

const app = getApps().length ? getApps()[0] : initializeApp();
const db = getFirestore(app);

const validId = value =>
  typeof value === "string" &&
  value.trim().length > 0 &&
  value.trim().length <= 128 &&
  !/[/.#?\[\]]/.test(value.trim());

export const acceptCampaignInvitation = onCall({
  region: "us-central1",
  maxInstances: 20
}, async request => {
  if (!request.auth?.uid) {
    throw new HttpsError("unauthenticated", "Entre na sua conta para aceitar o convite.");
  }

  const { campaignId, invitationId, token } = request.data || {};
  if (!validId(campaignId) || !validId(invitationId) ||
      typeof token !== "string" || !/^[a-f0-9]{64}$/i.test(token)) {
    throw new HttpsError("invalid-argument", "Dados do convite inválidos.");
  }

  const campaignRef = db.collection("campaigns").doc(campaignId);
  const invitationRef = campaignRef.collection("invitations").doc(invitationId);
  const memberRef = campaignRef.collection("members").doc(request.auth.uid);

  try {
    return await db.runTransaction(async transaction => {
      const [campaignSnapshot, invitationSnapshot, memberSnapshot] = await Promise.all([
        transaction.get(campaignRef),
        transaction.get(invitationRef),
        transaction.get(memberRef)
      ]);
      if (!campaignSnapshot.exists) {
        throw new HttpsError("not-found", "Campanha não encontrada.");
      }
      if (!invitationSnapshot.exists) {
        throw new HttpsError("not-found", "Convite não encontrado.");
      }

      const accepted = buildInvitationAcceptance({
        campaignId,
        userId: request.auth.uid,
        token,
        campaign: campaignSnapshot.data(),
        invitation: invitationSnapshot.data(),
        memberExists: memberSnapshot.exists,
        now: Date.now()
      });

      transaction.create(memberRef, accepted.membership);
      transaction.create(campaignRef.collection("participants").doc(request.auth.uid), {
        campaignId,
        userId: request.auth.uid,
        role: accepted.membership.role,
        status: accepted.membership.status,
        updatedAt: FieldValue.serverTimestamp()
      });
      transaction.update(invitationRef, {
        ...accepted.invitationUpdate,
        updatedAt: FieldValue.serverTimestamp()
      });
      return accepted.result;
    });
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    if (error?.code === 6 || error?.code === "already-exists") {
      throw new HttpsError("already-exists", "Você já participa desta campanha.");
    }
    throw new HttpsError("failed-precondition", error?.message || "Não foi possível aceitar o convite.");
  }
});


async function loadCampaignFileAccess(campaignId, fileId, userId) {
  const campaignRef = db.collection("campaigns").doc(campaignId);
  const membershipRef = campaignRef.collection("members").doc(userId);
  const fileRef = campaignRef.collection("files").doc(fileId);
  const [campaignSnapshot, membershipSnapshot, fileSnapshot] = await Promise.all([
    campaignRef.get(),
    membershipRef.get(),
    fileRef.get()
  ]);
  if (!campaignSnapshot.exists || !fileSnapshot.exists) {
    throw new HttpsError("not-found", "Arquivo ou campanha não encontrados.");
  }
  try {
    return {
      fileRef,
      access: validateCampaignFileAccess({
        campaignId,
        userId,
        campaign: campaignSnapshot.data(),
        membership: membershipSnapshot.exists ? membershipSnapshot.data() : null,
        metadata: fileSnapshot.data(),
        now: Date.now()
      })
    };
  } catch (error) {
    throw new HttpsError("permission-denied", error.message);
  }
}

export const getCampaignFileUrl = onCall({
  region: "us-central1",
  maxInstances: 20
}, async request => {
  if (!request.auth?.uid) {
    throw new HttpsError("unauthenticated", "Entre na sua conta para baixar arquivos.");
  }
  const { campaignId, fileId } = request.data || {};
  if (!validId(campaignId) || !validId(fileId)) {
    throw new HttpsError("invalid-argument", "Identificadores de arquivo inválidos.");
  }
  const { access } = await loadCampaignFileAccess(campaignId, fileId, request.auth.uid);
  try {
    const bucket = getStorage(app).bucket();
    const [url] = await bucket.file(access.path).getSignedUrl({
      action: "read",
      expires: access.expiresAt,
      version: "v4"
    });
    return { url, expiresAt: access.expiresAt };
  } catch {
    throw new HttpsError("internal", "Não foi possível gerar um link seguro para o arquivo.");
  }
});

export const deleteCampaignFile = onCall({
  region: "us-central1",
  maxInstances: 20
}, async request => {
  if (!request.auth?.uid) {
    throw new HttpsError("unauthenticated", "Entre na sua conta para excluir arquivos.");
  }
  const { campaignId, fileId } = request.data || {};
  if (!validId(campaignId) || !validId(fileId)) {
    throw new HttpsError("invalid-argument", "Identificadores de arquivo inválidos.");
  }
  const { fileRef, access } = await loadCampaignFileAccess(campaignId, fileId, request.auth.uid);
  if (!access.canDelete) {
    throw new HttpsError("permission-denied", "Somente quem enviou o arquivo ou os gestores podem excluí-lo.");
  }
  try {
    await getStorage(app).bucket().file(access.path).delete({ ignoreNotFound: true });
    await fileRef.delete();
    return { deleted: true };
  } catch {
    throw new HttpsError("internal", "Não foi possível excluir o arquivo.");
  }
});


export const rateCommunityTemplate = onCall({
  region: "us-central1",
  maxInstances: 30
}, async request => {
  if (!request.auth?.uid) {
    throw new HttpsError("unauthenticated", "Entre na sua conta para avaliar modelos.");
  }
  let input;
  try {
    input = validateCommunityRatingInput({
      userId: request.auth.uid,
      templateId: request.data?.templateId,
      stars: request.data?.stars,
      comment: request.data?.comment || ""
    });
  } catch (error) {
    throw new HttpsError("invalid-argument", error.message);
  }

  const templateRef = db.collection("communityTemplates").doc(input.templateId);
  const ratingRef = templateRef.collection("ratings").doc(input.userId);
  try {
    return await db.runTransaction(async transaction => {
      const [templateSnapshot, ratingSnapshot] = await Promise.all([
        transaction.get(templateRef),
        transaction.get(ratingRef)
      ]);
      if (!templateSnapshot.exists) {
        throw new HttpsError("not-found", "Modelo não encontrado.");
      }
      const template = templateSnapshot.data();
      if (template.status !== "published" ||
          !["public", "unlisted"].includes(template.visibility)) {
        throw new HttpsError("not-found", "Modelo não disponível para avaliação.");
      }
      if (template.authorId === input.userId) {
        throw new HttpsError("permission-denied", "Você não pode avaliar seu próprio modelo.");
      }
      const previousStars = ratingSnapshot.exists
        ? ratingSnapshot.data().stars
        : null;
      const aggregate = calculateRatingAggregate({
        currentAverage: template.ratingAverage || 0,
        currentCount: template.ratingCount || 0,
        previousStars,
        nextStars: input.stars
      });
      transaction.set(ratingRef, {
        userId: input.userId,
        stars: input.stars,
        comment: input.comment,
        updatedAt: FieldValue.serverTimestamp(),
        ...(ratingSnapshot.exists
          ? { createdAt: ratingSnapshot.data().createdAt || FieldValue.serverTimestamp() }
          : { createdAt: FieldValue.serverTimestamp() })
      });
      transaction.update(templateRef, {
        ...aggregate,
        updatedAt: FieldValue.serverTimestamp()
      });
      return aggregate;
    });
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Não foi possível registrar a avaliação.");
  }
});

export const downloadCommunityTemplate = onCall({
  region: "us-central1",
  maxInstances: 30
}, async request => {
  if (!request.auth?.uid) {
    throw new HttpsError("unauthenticated", "Entre na sua conta para importar modelos.");
  }
  const templateId = request.data?.templateId;
  if (!validId(templateId)) {
    throw new HttpsError("invalid-argument", "Identificador do modelo inválido.");
  }
  const templateRef = db.collection("communityTemplates").doc(templateId);
  try {
    return await db.runTransaction(async transaction => {
      const snapshot = await transaction.get(templateRef);
      if (!snapshot.exists) throw new HttpsError("not-found", "Modelo não encontrado.");
      const record = snapshot.data();
      if (record.status !== "published" ||
          !["public", "unlisted"].includes(record.visibility)) {
        throw new HttpsError("not-found", "Modelo não disponível.");
      }
      if (!record.payload || typeof record.payload !== "object" ||
          Array.isArray(record.payload)) {
        throw new HttpsError("failed-precondition", "O modelo contém dados inválidos.");
      }
      transaction.update(templateRef, {
        downloads: FieldValue.increment(1),
        updatedAt: FieldValue.serverTimestamp()
      });
      return {
        title: String(record.title || "Modelo"),
        category: String(record.category || "other"),
        payload: record.payload
      };
    });
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Não foi possível importar o modelo.");
  }
});
