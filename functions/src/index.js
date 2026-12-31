import { initializeApp, getApps } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { buildInvitationAcceptance } from "./invitation-core.js";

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
