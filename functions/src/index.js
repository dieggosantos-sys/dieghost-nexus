import { initializeApp, getApps } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { buildInvitationAcceptance } from "./invitation-core.js";
import { validateCampaignFileAccess } from "./campaign-files-core.js";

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
