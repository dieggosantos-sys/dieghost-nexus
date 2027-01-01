import { applyQuestRewardBundle } from "./reward-core.js";
import { initializeApp, getApps } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { buildInvitationAcceptance } from "./invitation-core.js";
import {
  normalizeCampaignDiePreset,
  rollCampaignDiceResult
} from "./dice-core.js";
import { createNPCBrain } from "./npc-brain-core.js";
import { validateCampaignFileAccess } from "./campaign-files-core.js";
import {
  applyParticipantQuestProgress,
  initializeParticipantQuestProgress,
  validateQuestRewardClaim,
  questDefinitionChangesProgression,
  validateQuestDefinition
} from "./quest-core.js";
import { createHash } from "node:crypto";
import {
  applyShopPurchaseToPortfolio,
  createTradeOffer,
  settleTradeOffer,
  transitionTradeOffer,
  createAuction as createAuctionRecord,
  escrowAuctionItem,
  placeAuctionBidWithEscrow,
  settleAuctionWithEscrow
} from "./market-core.js";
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


function questError(error, fallback) {
  if (error instanceof HttpsError) throw error;
  const message = error?.message || fallback;
  throw new HttpsError("failed-precondition", message);
}

async function requireQuestParticipant(transaction, campaignId, questId, userId) {
  const campaignRef = db.collection("campaigns").doc(campaignId);
  const memberRef = campaignRef.collection("members").doc(userId);
  const questRef = db.collection("quests").doc(questId);
  const progressRef = questRef.collection("participants").doc(userId);
  const [campaignSnapshot, memberSnapshot, questSnapshot, progressSnapshot] =
    await Promise.all([
      transaction.get(campaignRef),
      transaction.get(memberRef),
      transaction.get(questRef),
      transaction.get(progressRef)
    ]);
  if (!campaignSnapshot.exists || !questSnapshot.exists) {
    throw new HttpsError("not-found", "Campanha ou missão não encontrada.");
  }
  if (!memberSnapshot.exists || memberSnapshot.data().status !== "active") {
    throw new HttpsError("permission-denied", "Você não possui acesso ativo a esta campanha.");
  }
  const campaign = campaignSnapshot.data();
  const member = memberSnapshot.data();
  const quest = questSnapshot.data();
  if (campaign.status === "archived" || quest.campaignId !== campaignId ||
      quest.ownerId !== campaign.ownerId || ["failed", "archived"].includes(quest.status)) {
    throw new HttpsError("failed-precondition", "Esta missão não está disponível nesta campanha.");
  }
  if (quest.visibility === "gm" && !["owner", "gm", "co_gm"].includes(member.role)) {
    throw new HttpsError("permission-denied", "Esta missão é reservada à equipe de mestres.");
  }
  if (member.role === "spectator") {
    throw new HttpsError("permission-denied", "Espectadores não podem iniciar ou alterar o progresso de missões.");
  }
  return {
    campaign,
    member,
    quest,
    questRef,
    progressRef,
    progress: progressSnapshot.exists ? progressSnapshot.data() : null
  };
}

export const startCampaignQuest = onCall({
  region: "us-central1",
  maxInstances: 20
}, async request => {
  if (!request.auth?.uid) {
    throw new HttpsError("unauthenticated", "Entre na sua conta para iniciar uma missão.");
  }
  const { campaignId, questId } = request.data || {};
  if (!validId(campaignId) || !validId(questId)) {
    throw new HttpsError("invalid-argument", "Identificadores de campanha ou missão inválidos.");
  }
  try {
    return await db.runTransaction(async transaction => {
      const result = await requireQuestParticipant(
        transaction, campaignId, questId, request.auth.uid
      );
      if (result.progress) {
        throw new HttpsError("already-exists", "Você já iniciou esta missão.");
      }
      const prerequisiteIds = Array.isArray(result.quest.prerequisites)
        ? [...new Set(result.quest.prerequisites)]
        : [];
      if (prerequisiteIds.length > 50 || prerequisiteIds.some(id => !validId(id))) {
        throw new HttpsError("failed-precondition", "Pré-requisitos inválidos.");
      }
      const prerequisiteRefs = prerequisiteIds.map(id => db.collection("quests").doc(id));
      const prerequisiteProgressRefs = prerequisiteIds.map(id =>
        db.collection("quests").doc(id).collection("participants").doc(request.auth.uid)
      );
      const prerequisiteSnapshots = await Promise.all([
        ...prerequisiteRefs.map(ref => transaction.get(ref)),
        ...prerequisiteProgressRefs.map(ref => transaction.get(ref))
      ]);
      const count = prerequisiteIds.length;
      for (let index = 0; index < count; index++) {
        const prerequisite = prerequisiteSnapshots[index];
        const progress = prerequisiteSnapshots[index + count];
        if (!prerequisite.exists ||
            prerequisite.data().campaignId !== campaignId ||
            !progress.exists ||
            progress.data().status !== "completed") {
          throw new HttpsError("failed-precondition", "Conclua os pré-requisitos antes de iniciar esta missão.");
        }
      }
      if (result.quest.status !== "available") {
        throw new HttpsError("failed-precondition", "Esta missão não está disponível para início.");
      }
      const progress = initializeParticipantQuestProgress(
        { ...result.quest, id: questId, campaignId },
        request.auth.uid,
        Date.now()
      );
      transaction.create(result.progressRef, {
        ...progress,
        ownerId: result.campaign.ownerId,
        createdBy: request.auth.uid,
        updatedAt: FieldValue.serverTimestamp(),
        startedAt: FieldValue.serverTimestamp()
      });
      return {
        questId,
        status: progress.status,
        objectiveProgress: progress.objectiveProgress,
        completedObjectives: progress.completedObjectives
      };
    });
  } catch (error) {
    questError(error, "Não foi possível iniciar esta missão.");
  }
});

export const updateQuestObjectiveProgress = onCall({
  region: "us-central1",
  maxInstances: 20
}, async request => {
  if (!request.auth?.uid) {
    throw new HttpsError("unauthenticated", "Entre na sua conta para atualizar uma missão.");
  }
  const { campaignId, questId, objectiveId, mode, amount, value } = request.data || {};
  if (!validId(campaignId) || !validId(questId) || !validId(objectiveId)) {
    throw new HttpsError("invalid-argument", "Identificadores da missão ou objetivo inválidos.");
  }
  try {
    return await db.runTransaction(async transaction => {
      const result = await requireQuestParticipant(
        transaction, campaignId, questId, request.auth.uid
      );
      if (!result.progress) {
        throw new HttpsError("failed-precondition", "Inicie a missão antes de atualizar objetivos.");
      }
      const objective = result.quest.objectives.find(item => item.id === objectiveId);
      const manager = ["owner", "gm", "co_gm"].includes(result.member.role);
      if (!objective) throw new HttpsError("not-found", "Objetivo não encontrado.");
      if (!manager && (objective.hidden === true || objective.visibility === "gm")) {
        throw new HttpsError("permission-denied", "Este objetivo está oculto para jogadores.");
      }
      const updated = applyParticipantQuestProgress(
        result.quest,
        result.progress,
        objectiveId,
        { mode, amount, value },
        Date.now()
      );
      transaction.update(result.progressRef, {
        objectiveProgress: updated.objectiveProgress,
        completedObjectives: updated.completedObjectives,
        status: updated.status,
        updatedAt: FieldValue.serverTimestamp(),
        ...(updated.completedAt ? { completedAt: FieldValue.serverTimestamp() } : {})
      });
      return {
        questId,
        objectiveProgress: updated.objectiveProgress,
        completedObjectives: updated.completedObjectives,
        status: updated.status
      };
    });
  } catch (error) {
    questError(error, "Não foi possível atualizar o objetivo.");
  }
});

export const claimQuestRewards = onCall({
  region: "us-central1",
  maxInstances: 20
}, async request => {
  if (!request.auth?.uid) {
    throw new HttpsError("unauthenticated", "Entre na sua conta para reivindicar recompensas.");
  }
  const { campaignId, questId } = request.data || {};
  if (!validId(campaignId) || !validId(questId)) {
    throw new HttpsError("invalid-argument", "Identificadores de campanha ou missão inválidos.");
  }
  const userId = request.auth.uid;
  const claimId = createHash("sha256")
    .update(`${campaignId}\u0000${questId}\u0000${userId}`)
    .digest("hex");
  const claimRef = db.collection("campaigns").doc(campaignId)
    .collection("rewardClaims").doc(claimId);
  try {
    return await db.runTransaction(async transaction => {
      const result = await requireQuestParticipant(
        transaction, campaignId, questId, userId
      );
      const claimSnapshot = await transaction.get(claimRef);
      if (claimSnapshot.exists || result.progress?.rewardClaimed === true) {
        throw new HttpsError("already-exists", "As recompensas desta missão já foram reivindicadas.");
      }
      if (!result.progress) {
        throw new HttpsError("failed-precondition", "Você ainda não iniciou esta missão.");
      }
      const rewards = validateQuestRewardClaim(result.quest, result.progress);
      transaction.create(claimRef, {
        campaignId,
        questId,
        userId,
        ownerId: result.campaign.ownerId,
        createdBy: userId,
        status: "pending",
        rewards,
        createdAt: FieldValue.serverTimestamp()
      });
      transaction.update(result.progressRef, {
        rewardClaimed: true,
        rewardClaimId: claimId,
        updatedAt: FieldValue.serverTimestamp()
      });
      return { claimId, rewards, status: "pending" };
    });
  } catch (error) {
    questError(error, "Não foi possível reivindicar as recompensas.");
  }
});


export const updateCampaignQuestDefinition = onCall({
  region: "us-central1",
  maxInstances: 20
}, async request => {
  if (!request.auth?.uid) {
    throw new HttpsError("unauthenticated", "Entre na sua conta para editar uma missão.");
  }
  const { campaignId, questId, definition } = request.data || {};
  if (!validId(campaignId) || !validId(questId) ||
      !definition || typeof definition !== "object" || Array.isArray(definition)) {
    throw new HttpsError("invalid-argument", "Dados da missão inválidos.");
  }
  let normalized;
  try {
    normalized = validateQuestDefinition(definition, questId);
  } catch (error) {
    throw new HttpsError("invalid-argument", error.message);
  }
  const campaignRef = db.collection("campaigns").doc(campaignId);
  const memberRef = campaignRef.collection("members").doc(request.auth.uid);
  const questRef = db.collection("quests").doc(questId);
  const participantsQuery = questRef.collection("participants").limit(1);

  try {
    return await db.runTransaction(async transaction => {
      const [campaignSnapshot, memberSnapshot, questSnapshot, participantsSnapshot] =
        await Promise.all([
          transaction.get(campaignRef),
          transaction.get(memberRef),
          transaction.get(questRef),
          transaction.get(participantsQuery)
        ]);
      if (!campaignSnapshot.exists || !questSnapshot.exists) {
        throw new HttpsError("not-found", "Campanha ou missão não encontrada.");
      }
      if (!memberSnapshot.exists || memberSnapshot.data().status !== "active" ||
          !["owner", "gm", "co_gm"].includes(memberSnapshot.data().role)) {
        throw new HttpsError("permission-denied", "Somente gestores ativos podem editar missões.");
      }
      const campaign = campaignSnapshot.data();
      const current = questSnapshot.data();
      if (campaign.status === "archived" || current.campaignId !== campaignId ||
          current.ownerId !== campaign.ownerId) {
        throw new HttpsError("failed-precondition", "A missão não pertence a esta campanha.");
      }
      if (participantsSnapshot.size > 0 &&
          questDefinitionChangesProgression(current, normalized)) {
        throw new HttpsError(
          "failed-precondition",
          "Esta missão já possui participantes. Objetivos, pré-requisitos e recompensas não podem ser alterados após o início."
        );
      }
      transaction.update(questRef, {
        ...normalized,
        updatedAt: FieldValue.serverTimestamp()
      });
      return { questId, updated: true, progressionLocked: participantsSnapshot.size > 0 };
    });
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("failed-precondition", error?.message || "Não foi possível editar a missão.");
  }
});


function marketSafeId(value, label) {
  if (typeof value !== "string" || !value.trim() || value.length > 128 ||
      /[/.#?\\[\\]]/.test(value)) {
    throw new HttpsError("invalid-argument", `${label} inválido.`);
  }
  return value.trim();
}

async function getCampaignMarketMember(transaction, campaignId, userId) {
  const campaignRef = db.collection("campaigns").doc(campaignId);
  const memberRef = campaignRef.collection("members").doc(userId);
  const [campaignSnap, memberSnap] = await Promise.all([
    transaction.get(campaignRef),
    transaction.get(memberRef)
  ]);
  if (!campaignSnap.exists || campaignSnap.data().status === "archived") {
    throw new HttpsError("not-found", "Campanha não encontrada ou arquivada.");
  }
  const campaign = campaignSnap.data();
  const membership = memberSnap.exists ? memberSnap.data() : null;
  const role = campaign.ownerId === userId ? "owner" : membership?.role;
  if (campaign.ownerId !== userId &&
      (!membership || membership.userId !== userId || membership.status !== "active")) {
    throw new HttpsError("permission-denied", "É necessário ser membro ativo da campanha.");
  }
  return { campaign, membership: membership || { userId, role: "owner", status: "active" }, role };
}

function ensureMarketVisibility(shop, role) {
  if (shop.visibility === "gm" && !["owner", "gm", "co_gm"].includes(role)) {
    throw new HttpsError("permission-denied", "Esta loja está reservada à equipe de mestres.");
  }
}

function asMarketPortfolio(snapshot) {
  return snapshot.exists ? {
    balances: snapshot.data().balances || {},
    items: snapshot.data().items || [],
    auctionEscrow: snapshot.data().auctionEscrow || {}
  } : { balances: {}, items: [], auctionEscrow: {} };
}

export const purchaseShopItem = onCall({
  region: "us-central1",
  maxInstances: 40
}, async request => {
  const userId = request.auth?.uid;
  if (!userId) throw new HttpsError("unauthenticated", "Entre na sua conta para comprar.");
  const shopId = marketSafeId(request.data?.shopId, "Loja");
  const lines = request.data?.lines;
  if (!Array.isArray(lines)) throw new HttpsError("invalid-argument", "Itens da compra inválidos.");
  const discountBasisPoints = Number(request.data?.discountBasisPoints || 0);
  const shopRef = db.collection("shops").doc(shopId);
  const receiptRef = shopRef.collection("transactions").doc();
  try {
    return await db.runTransaction(async transaction => {
      const shopSnap = await transaction.get(shopRef);
      if (!shopSnap.exists) throw new HttpsError("not-found", "Loja não encontrada.");
      const shop = { ...shopSnap.data(), id: shopSnap.id };
      const { campaign, role } = await getCampaignMarketMember(transaction, shop.campaignId, userId);
      ensureMarketVisibility(shop, role);
      if (!shop.active || campaign.status === "archived") {
        throw new HttpsError("failed-precondition", "Esta loja não está disponível.");
      }
      const walletRef = db.collection("campaigns").doc(shop.campaignId)
        .collection("marketWallets").doc(userId);
      const walletSnap = await transaction.get(walletRef);
      let result;
      try {
        result = applyShopPurchaseToPortfolio(shop, asMarketPortfolio(walletSnap), lines, {
          buyerId: userId,
          discountBasisPoints,
          receiptId: receiptRef.id
        });
      } catch (error) {
        throw new HttpsError("failed-precondition", error.message);
      }
      transaction.update(shopRef, {
        items: result.shop.items,
        updatedAt: FieldValue.serverTimestamp()
      });
      transaction.set(walletRef, {
        campaignId: shop.campaignId,
        ownerId: campaign.ownerId,
        userId,
        balances: result.portfolio.balances,
        items: result.portfolio.items,
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });
      transaction.set(receiptRef, {
        ...result.receipt,
        id: receiptRef.id,
        createdAt: FieldValue.serverTimestamp()
      });
      return {
        receiptId: receiptRef.id,
        lines: result.receipt.lines,
        total: result.receipt.total,
        balances: result.portfolio.balances
      };
    });
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Não foi possível concluir a compra.");
  }
});

export const createPlayerTradeOffer = onCall({
  region: "us-central1",
  maxInstances: 30
}, async request => {
  const makerId = request.auth?.uid;
  if (!makerId) throw new HttpsError("unauthenticated", "Entre na sua conta para negociar.");
  const campaignId = marketSafeId(request.data?.campaignId, "Campanha");
  const targetId = marketSafeId(request.data?.targetId, "Destinatário");
  if (makerId === targetId) throw new HttpsError("invalid-argument", "Não é possível negociar consigo mesmo.");
  try {
    const [campaignSnap, makerSnap, targetSnap] = await Promise.all([
      db.collection("campaigns").doc(campaignId).get(),
      db.collection("campaigns").doc(campaignId).collection("members").doc(makerId).get(),
      db.collection("campaigns").doc(campaignId).collection("members").doc(targetId).get()
    ]);
    if (!campaignSnap.exists || campaignSnap.data().status === "archived") {
      throw new HttpsError("not-found", "Campanha não encontrada.");
    }
    const campaign = campaignSnap.data();
    const isActive = (snapshot, uid) => campaign.ownerId === uid ||
      (snapshot.exists && snapshot.data().userId === uid && snapshot.data().status === "active");
    if (!isActive(makerSnap, makerId) || !isActive(targetSnap, targetId)) {
      throw new HttpsError("permission-denied", "Ambos os participantes precisam ser membros ativos.");
    }
    const offerRef = db.collection("tradeOffers").doc();
    let offer;
    try {
      offer = createTradeOffer({
        ...request.data,
        id: offerRef.id,
        campaignId,
        ownerId: campaign.ownerId,
        makerId,
        targetId,
        now: Date.now(),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });
    } catch (error) {
      throw new HttpsError("invalid-argument", error.message);
    }
    await offerRef.create(offer);
    return { offerId: offerRef.id, status: offer.status, expiresAt: offer.expiresAt };
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Não foi possível criar a oferta de troca.");
  }
});

export const respondToPlayerTradeOffer = onCall({
  region: "us-central1",
  maxInstances: 30
}, async request => {
  const actorId = request.auth?.uid;
  if (!actorId) throw new HttpsError("unauthenticated", "Entre na sua conta para responder.");
  const offerId = marketSafeId(request.data?.offerId, "Oferta");
  const action = request.data?.action;
  if (!["accept", "decline", "cancel"].includes(action)) {
    throw new HttpsError("invalid-argument", "Ação de troca inválida.");
  }
  const offerRef = db.collection("tradeOffers").doc(offerId);
  try {
    return await db.runTransaction(async transaction => {
      const offerSnap = await transaction.get(offerRef);
      if (!offerSnap.exists) throw new HttpsError("not-found", "Oferta não encontrada.");
      const offer = { ...offerSnap.data(), id: offerSnap.id };
      const campaignId = marketSafeId(offer.campaignId, "Campanha");
      if (![offer.makerId, offer.targetId].includes(actorId)) {
        throw new HttpsError("permission-denied", "Você não participa desta oferta.");
      }
      const makerRef = db.collection("campaigns").doc(campaignId).collection("members").doc(offer.makerId);
      const targetRef = db.collection("campaigns").doc(campaignId).collection("members").doc(offer.targetId);
      const makerWalletRef = db.collection("campaigns").doc(campaignId).collection("marketWallets").doc(offer.makerId);
      const targetWalletRef = db.collection("campaigns").doc(campaignId).collection("marketWallets").doc(offer.targetId);
      const [makerMember, targetMember] = await Promise.all([
        transaction.get(makerRef),
        transaction.get(targetRef)
      ]);
      const active = (snapshot, uid) => offer.ownerId === uid ||
        (snapshot.exists && snapshot.data().userId === uid && snapshot.data().status === "active");
      if (!active(makerMember, offer.makerId) || !active(targetMember, offer.targetId)) {
        throw new HttpsError("permission-denied", "Os dois participantes precisam continuar ativos.");
      }
      if (action !== "accept") {
        let updated;
        try {
          updated = transitionTradeOffer(offer, actorId, action, Date.now());
        } catch (error) {
          throw new HttpsError("failed-precondition", error.message);
        }
        transaction.update(offerRef, {
          status: updated.status,
          updatedAt: FieldValue.serverTimestamp()
        });
        return { status: updated.status };
      }
      const [makerWalletSnap, targetWalletSnap] = await Promise.all([
        transaction.get(makerWalletRef),
        transaction.get(targetWalletRef)
      ]);
      let result;
      try {
        result = settleTradeOffer(
          offer,
          asMarketPortfolio(makerWalletSnap),
          asMarketPortfolio(targetWalletSnap),
          Date.now()
        );
      } catch (error) {
        throw new HttpsError("failed-precondition", error.message);
      }
      transaction.set(makerWalletRef, {
        campaignId,
        ownerId: offer.ownerId,
        userId: offer.makerId,
        ...result.makerPortfolio,
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });
      transaction.set(targetWalletRef, {
        campaignId,
        ownerId: offer.ownerId,
        userId: offer.targetId,
        ...result.targetPortfolio,
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });
      transaction.update(offerRef, {
        status: "accepted",
        acceptedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });
      return { status: "accepted" };
    });
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Não foi possível atualizar a troca.");
  }
});


export const adjustCampaignMarketCurrency = onCall({
  region: "us-central1",
  maxInstances: 30
}, async request => {
  const actorId = request.auth?.uid;
  if (!actorId) throw new HttpsError("unauthenticated", "Entre na sua conta.");
  const campaignId = marketSafeId(request.data?.campaignId, "Campanha");
  const targetId = marketSafeId(request.data?.targetId, "Participante");
  const currency = marketSafeId(request.data?.currency, "Moeda");
  const delta = Number(request.data?.delta);
  const reason = String(request.data?.reason || "").trim().slice(0, 300);
  if (!Number.isSafeInteger(delta) || delta === 0 || Math.abs(delta) > 1000000000) {
    throw new HttpsError("invalid-argument", "Ajuste de moeda inválido.");
  }
  if (!reason) throw new HttpsError("invalid-argument", "Informe o motivo do ajuste.");
  const campaignRef = db.collection("campaigns").doc(campaignId);
  const targetMemberRef = campaignRef.collection("members").doc(targetId);
  const targetWalletRef = campaignRef.collection("marketWallets").doc(targetId);
  const ledgerRef = campaignRef.collection("marketLedger").doc();
  try {
    return await db.runTransaction(async transaction => {
      const [campaignSnap, actorSnap, targetSnap, walletSnap] = await Promise.all([
        transaction.get(campaignRef),
        transaction.get(campaignRef.collection("members").doc(actorId)),
        transaction.get(targetMemberRef),
        transaction.get(targetWalletRef)
      ]);
      if (!campaignSnap.exists) throw new HttpsError("not-found", "Campanha não encontrada.");
      const campaign = campaignSnap.data();
      const actorRole = campaign.ownerId === actorId
        ? "owner"
        : (actorSnap.exists && actorSnap.data().status === "active" ? actorSnap.data().role : null);
      if (!["owner", "gm", "co_gm"].includes(actorRole)) {
        throw new HttpsError("permission-denied", "Somente a equipe de mestres pode ajustar saldos.");
      }
      const targetActive = campaign.ownerId === targetId ||
        (targetSnap.exists && targetSnap.data().status === "active" && targetSnap.data().userId === targetId);
      if (!targetActive) throw new HttpsError("failed-precondition", "O destinatário não é membro ativo.");
      const wallet = walletSnap.exists ? walletSnap.data() : {
        balances: {},
        items: []
      };
      const balances = { ...(wallet.balances || {}) };
      const next = (Number(balances[currency]) || 0) + delta;
      if (!Number.isSafeInteger(next) || next < 0 || next > 1000000000) {
        throw new HttpsError("failed-precondition", "O saldo resultante é inválido ou insuficiente.");
      }
      balances[currency] = next;
      transaction.set(targetWalletRef, {
        campaignId,
        ownerId: campaign.ownerId,
        userId: targetId,
        balances,
        items: wallet.items || [],
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });
      transaction.set(ledgerRef, {
        campaignId,
        ownerId: campaign.ownerId,
        actorId,
        targetId,
        currency,
        delta,
        reason,
        createdAt: FieldValue.serverTimestamp()
      });
      return { currency, balance: next, ledgerId: ledgerRef.id };
    });
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Não foi possível ajustar o saldo.");
  }
});


export const createCampaignAuction = onCall({
  region: "us-central1",
  maxInstances: 30
}, async request => {
  const sellerId = request.auth?.uid;
  if (!sellerId) throw new HttpsError("unauthenticated", "Entre na sua conta para anunciar um item.");
  const campaignId = marketSafeId(request.data?.campaignId, "Campanha");
  const itemId = marketSafeId(request.data?.itemId, "Item");
  const quantity = Number(request.data?.quantity);
  const walletRef = db.collection("campaigns").doc(campaignId)
    .collection("marketWallets").doc(sellerId);
  const auctionRef = db.collection("auctions").doc();
  try {
    return await db.runTransaction(async transaction => {
      const { campaign } = await getCampaignMarketMember(transaction, campaignId, sellerId);
      const walletSnap = await transaction.get(walletRef);
      if (!walletSnap.exists) throw new HttpsError("failed-precondition", "Sua carteira não possui itens para anunciar.");
      const portfolio = asMarketPortfolio(walletSnap);
      const item = portfolio.items.find(entry => entry.itemId === itemId);
      if (!item) throw new HttpsError("failed-precondition", "Você não possui esse item.");
      let auction;
      let escrow;
      try {
        auction = createAuctionRecord({
          id: auctionRef.id,
          campaignId,
          ownerId: campaign.ownerId,
          sellerId,
          itemId,
          itemName: item.name,
          quantity,
          currency: request.data?.currency,
          startPrice: request.data?.startPrice,
          minimumIncrement: request.data?.minimumIncrement,
          endsAt: request.data?.endsAt,
          now: Date.now(),
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp()
        });
        escrow = escrowAuctionItem(auction, portfolio);
      } catch (error) {
        throw new HttpsError("failed-precondition", error.message);
      }
      transaction.set(walletRef, {
        campaignId,
        ownerId: campaign.ownerId,
        userId: sellerId,
        ...escrow.sellerPortfolio,
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });
      transaction.create(auctionRef, {
        ...escrow.auction,
        createdBy: sellerId,
        visibility: "campaign",
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });
      return { auctionId: auctionRef.id, itemName: item.name, status: "open" };
    });
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Não foi possível criar o leilão.");
  }
});

export const placeCampaignAuctionBid = onCall({
  region: "us-central1",
  maxInstances: 40
}, async request => {
  const bidderId = request.auth?.uid;
  if (!bidderId) throw new HttpsError("unauthenticated", "Entre na sua conta para dar lances.");
  const auctionId = marketSafeId(request.data?.auctionId, "Leilão");
  const bidAmount = Number(request.data?.amount);
  const auctionRef = db.collection("auctions").doc(auctionId);
  try {
    return await db.runTransaction(async transaction => {
      const auctionSnap = await transaction.get(auctionRef);
      if (!auctionSnap.exists) throw new HttpsError("not-found", "Leilão não encontrado.");
      const auction = { ...auctionSnap.data(), id: auctionSnap.id };
      const campaignId = marketSafeId(auction.campaignId, "Campanha");
      await getCampaignMarketMember(transaction, campaignId, bidderId);
      const bidderWalletRef = db.collection("campaigns").doc(campaignId)
        .collection("marketWallets").doc(bidderId);
      const previousWalletRef = auction.highestBidderId
        ? db.collection("campaigns").doc(campaignId)
          .collection("marketWallets").doc(auction.highestBidderId)
        : null;
      const bidderWalletSnap = await transaction.get(bidderWalletRef);
      const previousWalletSnap = previousWalletRef && auction.highestBidderId !== bidderId
        ? await transaction.get(previousWalletRef)
        : bidderWalletSnap;
      if (!bidderWalletSnap.exists) throw new HttpsError("failed-precondition", "Sua carteira não possui saldo.");
      let result;
      try {
        result = placeAuctionBidWithEscrow(
          auction,
          bidderId,
          bidAmount,
          asMarketPortfolio(bidderWalletSnap),
          previousWalletSnap?.exists ? asMarketPortfolio(previousWalletSnap) : null,
          Date.now()
        );
      } catch (error) {
        throw new HttpsError("failed-precondition", error.message);
      }
      transaction.set(bidderWalletRef, {
        campaignId,
        ownerId: auction.ownerId,
        userId: bidderId,
        ...result.bidderPortfolio,
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });
      if (auction.highestBidderId && auction.highestBidderId !== bidderId) {
        transaction.set(previousWalletRef, {
          campaignId,
          ownerId: auction.ownerId,
          userId: auction.highestBidderId,
          ...result.previousBidderPortfolio,
          updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });
      }
      transaction.update(auctionRef, {
        highestBid: result.auction.highestBid,
        highestBidderId: result.auction.highestBidderId,
        bidsCount: result.auction.bidsCount,
        updatedAt: FieldValue.serverTimestamp()
      });
      const bidRef = auctionRef.collection("bids").doc();
      transaction.create(bidRef, {
        campaignId,
        auctionId,
        bidderId,
        amount: bidAmount,
        currency: auction.currency,
        createdAt: FieldValue.serverTimestamp()
      });
      return { auctionId, highestBid: result.auction.highestBid, bidsCount: result.auction.bidsCount };
    });
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Não foi possível registrar o lance.");
  }
});

export const settleCampaignAuction = onCall({
  region: "us-central1",
  maxInstances: 30
}, async request => {
  const actorId = request.auth?.uid;
  if (!actorId) throw new HttpsError("unauthenticated", "Entre na sua conta para liquidar o leilão.");
  const auctionId = marketSafeId(request.data?.auctionId, "Leilão");
  const auctionRef = db.collection("auctions").doc(auctionId);
  try {
    return await db.runTransaction(async transaction => {
      const auctionSnap = await transaction.get(auctionRef);
      if (!auctionSnap.exists) throw new HttpsError("not-found", "Leilão não encontrado.");
      const auction = { ...auctionSnap.data(), id: auctionSnap.id };
      const campaignId = marketSafeId(auction.campaignId, "Campanha");
      await getCampaignMarketMember(transaction, campaignId, actorId);
      const sellerWalletRef = db.collection("campaigns").doc(campaignId)
        .collection("marketWallets").doc(auction.sellerId);
      const winnerWalletRef = auction.highestBidderId
        ? db.collection("campaigns").doc(campaignId)
          .collection("marketWallets").doc(auction.highestBidderId)
        : null;
      const sellerWalletSnap = await transaction.get(sellerWalletRef);
      const winnerWalletSnap = winnerWalletRef ? await transaction.get(winnerWalletRef) : null;
      if (!sellerWalletSnap.exists) throw new HttpsError("failed-precondition", "Carteira do vendedor não encontrada.");
      let result;
      try {
        result = settleAuctionWithEscrow(
          auction,
          asMarketPortfolio(sellerWalletSnap),
          winnerWalletSnap?.exists ? asMarketPortfolio(winnerWalletSnap) : null,
          Date.now()
        );
      } catch (error) {
        throw new HttpsError("failed-precondition", error.message);
      }
      transaction.set(sellerWalletRef, {
        campaignId,
        ownerId: auction.ownerId,
        userId: auction.sellerId,
        ...result.sellerPortfolio,
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });
      if (winnerWalletRef && result.winnerPortfolio) {
        transaction.set(winnerWalletRef, {
          campaignId,
          ownerId: auction.ownerId,
          userId: auction.highestBidderId,
          ...result.winnerPortfolio,
          updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });
      }
      transaction.update(auctionRef, {
        status: result.auction.status,
        winnerId: result.auction.winnerId,
        finalPrice: result.auction.finalPrice,
        settledAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });
      return {
        status: result.auction.status,
        winnerId: result.auction.winnerId,
        finalPrice: result.auction.finalPrice
      };
    });
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Não foi possível liquidar o leilão.");
  }
});


export const claimCampaignQuestRewards = onCall({
  region: "us-central1",
  maxInstances: 40
}, async request => {
  const userId = request.auth?.uid;
  if (!userId) throw new HttpsError("unauthenticated", "Entre na sua conta para reivindicar recompensas.");

  const questId = marketSafeId(request.data?.questId, "Missão");
  const requestedCharacterId = request.data?.characterId
    ? marketSafeId(request.data.characterId, "Personagem")
    : null;
  const questRef = db.collection("quests").doc(questId);
  const ledgerRef = db.collection("questRewardClaims").doc();

  try {
    return await db.runTransaction(async transaction => {
      const questSnap = await transaction.get(questRef);
      if (!questSnap.exists) throw new HttpsError("not-found", "Missão não encontrada.");
      const quest = { ...questSnap.data(), id: questSnap.id };
      const campaignId = marketSafeId(quest.campaignId, "Campanha");
      const { campaign, role } = await getCampaignMarketMember(transaction, campaignId, userId);

      if (quest.visibility === "gm" && !["owner", "gm", "co_gm"].includes(role)) {
        throw new HttpsError("permission-denied", "Esta missão está reservada à equipe de mestres.");
      }
      if (quest.status !== "completed") {
        throw new HttpsError("failed-precondition", "Conclua a missão antes de reivindicar recompensas.");
      }
      if (quest.rewardClaimed === true) {
        throw new HttpsError("already-exists", "As recompensas desta missão já foram reivindicadas.");
      }

      const rewards = Array.isArray(quest.rewards) ? quest.rewards : [];
      const requiresCharacter = rewards.some(reward => ["xp", "rank"].includes(reward.type));
      if (requiresCharacter && !requestedCharacterId) {
        throw new HttpsError("invalid-argument", "Informe o personagem que receberá experiência ou rank.");
      }
      const characterRef = requestedCharacterId
        ? db.collection("characters").doc(requestedCharacterId)
        : null;
      const walletRef = db.collection("campaigns").doc(campaignId)
        .collection("marketWallets").doc(userId);
      const progressionRef = requestedCharacterId
        ? characterRef.collection("progression").doc("state")
        : null;
      const progressionEventRef = requestedCharacterId
        ? characterRef.collection("progressionEvents").doc()
        : null;

      const [characterSnap, walletSnap, progressionSnap] = await Promise.all([
        characterRef ? transaction.get(characterRef) : Promise.resolve(null),
        transaction.get(walletRef),
        progressionRef ? transaction.get(progressionRef) : Promise.resolve(null)
      ]);

      let character = null;
      if (characterSnap) {
        if (!characterSnap.exists) {
          throw new HttpsError("not-found", "Personagem não encontrado.");
        }
        character = characterSnap.data();
        if (character.ownerId !== userId || character.campaignId !== campaignId) {
          throw new HttpsError("permission-denied", "O personagem precisa pertencer a você e à campanha.");
        }
      }

      const walletData = walletSnap.exists ? walletSnap.data() : {
        balances: {},
        items: [],
        auctionEscrow: {}
      };
      const progressionData = progressionSnap?.exists ? progressionSnap.data() : {};
      const currentProgression = {
        experience: Number(
          progressionData.experience ??
          character?.experience ??
          character?.exp ??
          0
        ),
        rank: String(progressionData.rank ?? character?.rank ?? "")
      };

      let result;
      try {
        result = applyQuestRewardBundle(
          quest,
          {
            balances: walletData.balances || {},
            items: walletData.items || [],
            auctionEscrow: walletData.auctionEscrow || {}
          },
          currentProgression,
          {
            campaignId,
            characterId: requestedCharacterId,
            ownerId: userId,
            now: FieldValue.serverTimestamp()
          }
        );
      } catch (error) {
        throw new HttpsError("failed-precondition", error.message);
      }

      transaction.set(walletRef, {
        campaignId,
        ownerId: campaign.ownerId,
        userId,
        ...result.portfolio,
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });

      if (characterRef && result.progression) {
        transaction.set(progressionRef, {
          campaignId,
          ownerId: userId,
          characterId: requestedCharacterId,
          experience: result.progression.experience,
          rank: result.progression.rank,
          updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });
        transaction.update(characterRef, {
          "progression.experience": result.progression.experience,
          "progression.rank": result.progression.rank,
          "progression.updatedAt": FieldValue.serverTimestamp()
        });
        transaction.create(progressionEventRef, {
          id: progressionEventRef.id,
          campaignId,
          ownerId: userId,
          characterId: requestedCharacterId,
          actorId: userId,
          experienceDelta: result.grant.experience,
          previousExperience: currentProgression.experience,
          nextExperience: result.progression.experience,
          previousRank: currentProgression.rank,
          nextRank: result.progression.rank,
          reason: `Quest reward: ${quest.title || questId}`,
          source: "quest_reward",
          questId,
          createdAt: FieldValue.serverTimestamp()
        });
      }

      transaction.update(questRef, {
        rewardClaimed: true,
        rewardClaimedBy: userId,
        rewardClaimedAt: FieldValue.serverTimestamp(),
        rewardClaimId: ledgerRef.id,
        rewardCharacterId: requestedCharacterId,
        updatedAt: FieldValue.serverTimestamp()
      });

      transaction.create(ledgerRef, {
        id: ledgerRef.id,
        campaignId,
        ownerId: campaign.ownerId,
        questId,
        characterId: requestedCharacterId,
        userId,
        grant: result.grant,
        createdAt: FieldValue.serverTimestamp()
      });

      return {
        questId,
        claimId: ledgerRef.id,
        characterId: requestedCharacterId,
        experience: result.progression?.experience ?? null,
        rank: result.progression?.rank ?? null,
        balances: result.portfolio.balances,
        items: result.grant.items,
        customRewards: result.grant.custom
      };
    });
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Não foi possível reivindicar as recompensas.");
  }
});


export const installCommunityContent = onCall({
  region: "us-central1",
  maxInstances: 30
}, async request => {
  const userId = request.auth?.uid;
  if (!userId) throw new HttpsError("unauthenticated", "Entre na sua conta para instalar conteúdo.");
  const templateId = marketSafeId(request.data?.templateId, "Conteúdo");
  const templateRef = db.collection("nexusCommunityCatalog").doc(templateId);
  const installRef = db.collection("nexusCommunityLibrary").doc(userId)
    .collection("items").doc(templateId);
  try {
    return await db.runTransaction(async transaction => {
      const [templateSnap, installSnap] = await Promise.all([
        transaction.get(templateRef),
        transaction.get(installRef)
      ]);
      if (!templateSnap.exists) throw new HttpsError("not-found", "Conteúdo não encontrado.");
      const template = templateSnap.data();
      if (template.status !== "approved" || template.visibility !== "public") {
        throw new HttpsError("permission-denied", "Este conteúdo ainda não está disponível para instalação.");
      }
      if (installSnap.exists) return { installed: true, alreadyInstalled: true };
      transaction.create(installRef, {
        id: templateId,
        sourceTemplateId: templateId,
        title: template.title,
        description: template.description,
        category: template.category,
        tags: template.tags || [],
        content: template.content,
        version: template.version || 1,
        authorId: template.authorId,
        installedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });
      transaction.update(templateRef, {
        downloads: Number(template.downloads || 0) + 1,
        updatedAt: FieldValue.serverTimestamp()
      });
      return { installed: true, alreadyInstalled: false };
    });
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Não foi possível instalar o conteúdo.");
  }
});

export const rateCommunityContent = onCall({
  region: "us-central1",
  maxInstances: 30
}, async request => {
  const userId = request.auth?.uid;
  if (!userId) throw new HttpsError("unauthenticated", "Entre na sua conta para avaliar.");
  const templateId = marketSafeId(request.data?.templateId, "Conteúdo");
  const rating = Number(request.data?.rating);
  const comment = String(request.data?.comment || "").trim().slice(0, 500);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new HttpsError("invalid-argument", "A avaliação precisa ser de 1 a 5.");
  }
  const templateRef = db.collection("nexusCommunityCatalog").doc(templateId);
  const ratingRef = templateRef.collection("ratings").doc(userId);
  try {
    return await db.runTransaction(async transaction => {
      const [templateSnap, ratingSnap] = await Promise.all([
        transaction.get(templateRef),
        transaction.get(ratingRef)
      ]);
      if (!templateSnap.exists) throw new HttpsError("not-found", "Conteúdo não encontrado.");
      const template = templateSnap.data();
      if (template.status !== "approved" || template.visibility !== "public") {
        throw new HttpsError("failed-precondition", "Somente conteúdo público aprovado pode receber avaliações.");
      }
      const count = Math.max(0, Number(template.ratingCount || 0));
      const previous = ratingSnap.exists ? Number(ratingSnap.data().rating || 0) : 0;
      const sum = Number.isFinite(Number(template.ratingSum))
        ? Number(template.ratingSum)
        : Number(template.averageRating || 0) * count;
      const nextCount = ratingSnap.exists ? count : count + 1;
      const nextSum = sum - previous + rating;
      const average = nextCount ? Math.round(nextSum / nextCount * 100) / 100 : 0;
      transaction.set(ratingRef, {
        userId,
        rating,
        comment,
        createdAt: ratingSnap.exists
          ? ratingSnap.data().createdAt
          : FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });
      transaction.update(templateRef, {
        ratingCount: nextCount,
        ratingSum: nextSum,
        averageRating: average,
        updatedAt: FieldValue.serverTimestamp()
      });
      return { ratingCount: nextCount, averageRating: average };
    });
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Não foi possível salvar a avaliação.");
  }
});

export const reportCommunityContent = onCall({
  region: "us-central1",
  maxInstances: 20
}, async request => {
  const userId = request.auth?.uid;
  if (!userId) throw new HttpsError("unauthenticated", "Entre na sua conta para denunciar.");
  const templateId = marketSafeId(request.data?.templateId, "Conteúdo");
  const reason = String(request.data?.reason || "").trim().slice(0, 500);
  if (!reason) throw new HttpsError("invalid-argument", "Informe o motivo da denúncia.");
  const templateRef = db.collection("nexusCommunityCatalog").doc(templateId);
  const reportRef = db.collection("nexusCommunityReports").doc();
  try {
    await db.runTransaction(async transaction => {
      const templateSnap = await transaction.get(templateRef);
      if (!templateSnap.exists || templateSnap.data().status !== "approved") {
        throw new HttpsError("not-found", "Conteúdo público não encontrado.");
      }
      transaction.create(reportRef, {
        id: reportRef.id,
        templateId,
        authorId: templateSnap.data().authorId,
        reporterId: userId,
        reason,
        status: "open",
        createdAt: FieldValue.serverTimestamp()
      });
    });
    return { reportId: reportRef.id, status: "open" };
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Não foi possível enviar a denúncia.");
  }
});

export const moderateCommunityContent = onCall({
  region: "us-central1",
  maxInstances: 10
}, async request => {
  const moderatorId = request.auth?.uid;
  if (!moderatorId) throw new HttpsError("unauthenticated", "Entre na sua conta.");
  if (request.auth.token.admin !== true && request.auth.token.moderator !== true) {
    throw new HttpsError("permission-denied", "Somente moderadores autorizados podem aprovar conteúdo.");
  }
  const templateId = marketSafeId(request.data?.templateId, "Conteúdo");
  const status = request.data?.status;
  const note = String(request.data?.note || "").trim().slice(0, 500);
  if (!["approved", "rejected"].includes(status)) {
    throw new HttpsError("invalid-argument", "Status de moderação inválido.");
  }
  const templateRef = db.collection("nexusCommunityCatalog").doc(templateId);
  try {
    await db.runTransaction(async transaction => {
      const templateSnap = await transaction.get(templateRef);
      if (!templateSnap.exists) throw new HttpsError("not-found", "Conteúdo não encontrado.");
      transaction.update(templateRef, {
        status,
        moderatedBy: moderatorId,
        moderatedAt: FieldValue.serverTimestamp(),
        moderationNote: note.slice(0, 500),
        updatedAt: FieldValue.serverTimestamp()
      });
    });
    return { templateId, status };
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Não foi possível moderar o conteúdo.");
  }
});


export const adjustCharacterProgression = onCall({
  region: "us-central1",
  maxInstances: 30
}, async request => {
  const actorId = request.auth?.uid;
  if (!actorId) throw new HttpsError("unauthenticated", "Entre na sua conta.");
  const campaignId = marketSafeId(request.data?.campaignId, "Campanha");
  const characterId = marketSafeId(request.data?.characterId, "Personagem");
  const delta = Number(request.data?.experienceDelta);
  const requestedRank = request.data?.rank == null
    ? null
    : String(request.data.rank).trim().slice(0, 80);
  const reason = String(request.data?.reason || "").trim().slice(0, 300);
  if (!Number.isSafeInteger(delta) || delta === 0 || Math.abs(delta) > 1000000000) {
    throw new HttpsError("invalid-argument", "Ajuste de experiência inválido.");
  }
  if (!reason) throw new HttpsError("invalid-argument", "Informe o motivo do ajuste.");
  const characterRef = db.collection("characters").doc(characterId);
  const progressionRef = characterRef.collection("progression").doc("state");
  const ledgerRef = characterRef.collection("progressionEvents").doc();
  try {
    return await db.runTransaction(async transaction => {
      const { campaign, role } = await getCampaignMarketMember(transaction, campaignId, actorId);
      if (!["owner", "gm", "co_gm"].includes(role)) {
        throw new HttpsError("permission-denied", "Somente a equipe de mestres pode ajustar a progressão.");
      }
      const [characterSnap, progressionSnap] = await Promise.all([
        transaction.get(characterRef),
        transaction.get(progressionRef)
      ]);
      if (!characterSnap.exists) throw new HttpsError("not-found", "Personagem não encontrado.");
      const character = characterSnap.data();
      if (character.campaignId !== campaignId) {
        throw new HttpsError("failed-precondition", "O personagem não pertence a esta campanha.");
      }
      const current = progressionSnap.exists ? progressionSnap.data() : {};
      const previousExperience = Number(
        current.experience ?? character.progression?.experience ?? character.experience ?? character.exp ?? 0
      );
      if (!Number.isSafeInteger(previousExperience) || previousExperience < 0) {
        throw new HttpsError("failed-precondition", "A experiência atual do personagem está inválida.");
      }
      const nextExperience = previousExperience + delta;
      if (!Number.isSafeInteger(nextExperience) || nextExperience < 0 || nextExperience > 1000000000) {
        throw new HttpsError("failed-precondition", "A experiência resultante precisa estar entre 0 e 1 bilhão.");
      }
      const nextRank = requestedRank === null
        ? String(current.rank ?? character.progression?.rank ?? character.rank ?? "").slice(0, 80)
        : requestedRank;
      transaction.set(progressionRef, {
        campaignId,
        ownerId: character.ownerId,
        characterId,
        experience: nextExperience,
        rank: nextRank,
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });
      transaction.update(characterRef, {
        "progression.experience": nextExperience,
        "progression.rank": nextRank,
        "progression.updatedAt": FieldValue.serverTimestamp()
      });
      transaction.create(ledgerRef, {
        id: ledgerRef.id,
        campaignId,
        ownerId: campaign.ownerId,
        characterId,
        actorId,
        previousExperience,
        experienceDelta: delta,
        nextExperience,
        previousRank: String(current.rank ?? character.rank ?? ""),
        nextRank,
        reason,
        createdAt: FieldValue.serverTimestamp()
      });
      return { characterId, previousExperience, experience: nextExperience, rank: nextRank, eventId: ledgerRef.id };
    });
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Não foi possível ajustar a progressão do personagem.");
  }
});


export const resolveCommunityReport = onCall({
  region: "us-central1",
  maxInstances: 10
}, async request => {
  const moderatorId = request.auth?.uid;
  if (!moderatorId) throw new HttpsError("unauthenticated", "Entre na sua conta.");
  if (request.auth.token.admin !== true && request.auth.token.moderator !== true) {
    throw new HttpsError("permission-denied", "Somente moderadores podem encerrar denúncias.");
  }
  const reportId = marketSafeId(request.data?.reportId, "Denúncia");
  const status = request.data?.status;
  const note = String(request.data?.note || "").trim().slice(0, 500);
  if (!["reviewed", "dismissed", "actioned"].includes(status)) {
    throw new HttpsError("invalid-argument", "Resultado da denúncia inválido.");
  }
  const reportRef = db.collection("nexusCommunityReports").doc(reportId);
  try {
    await db.runTransaction(async transaction => {
      const snapshot = await transaction.get(reportRef);
      if (!snapshot.exists) throw new HttpsError("not-found", "Denúncia não encontrada.");
      if (snapshot.data().status !== "open") {
        throw new HttpsError("failed-precondition", "Esta denúncia já foi analisada.");
      }
      transaction.update(reportRef, {
        status,
        moderatorId,
        moderatorNote: note,
        reviewedAt: FieldValue.serverTimestamp()
      });
    });
    return { reportId, status };
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Não foi possível encerrar a denúncia.");
  }
});


export const saveCampaignDiePreset = onCall({
  region: "us-central1",
  maxInstances: 30
}, async request => {
  const actorId = request.auth?.uid;
  if (!actorId) throw new HttpsError("unauthenticated", "Entre na sua conta.");
  const campaignId = marketSafeId(request.data?.campaignId, "Campanha");
  const presetRef = db.collection("campaignDice").doc();
  try {
    return await db.runTransaction(async transaction => {
      const { campaign, role } = await getCampaignMarketMember(transaction, campaignId, actorId);
      if (!["owner", "gm", "co_gm"].includes(role)) {
        throw new HttpsError("permission-denied", "Somente mestres podem criar dados da campanha.");
      }
      let preset;
      try {
        preset = normalizeCampaignDiePreset(request.data, {
          id: presetRef.id,
          campaignId,
          ownerId: campaign.ownerId,
          createdBy: actorId,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp()
        });
      } catch (error) {
        throw new HttpsError("invalid-argument", error.message);
      }
      transaction.create(presetRef, preset);
      return { presetId: presetRef.id, name: preset.name, faces: preset.faces.length };
    });
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Não foi possível salvar o dado personalizado.");
  }
});

export const deleteCampaignDiePreset = onCall({
  region: "us-central1",
  maxInstances: 30
}, async request => {
  const actorId = request.auth?.uid;
  if (!actorId) throw new HttpsError("unauthenticated", "Entre na sua conta.");
  const campaignId = marketSafeId(request.data?.campaignId, "Campanha");
  const presetId = marketSafeId(request.data?.presetId, "Dado");
  const presetRef = db.collection("campaignDice").doc(presetId);
  try {
    await db.runTransaction(async transaction => {
      const { role } = await getCampaignMarketMember(transaction, campaignId, actorId);
      if (!["owner", "gm", "co_gm"].includes(role)) {
        throw new HttpsError("permission-denied", "Somente mestres podem excluir dados da campanha.");
      }
      const snapshot = await transaction.get(presetRef);
      if (!snapshot.exists || snapshot.data().campaignId !== campaignId) {
        throw new HttpsError("not-found", "Dado personalizado não encontrado.");
      }
      transaction.delete(presetRef);
    });
    return { presetId, deleted: true };
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Não foi possível excluir o dado personalizado.");
  }
});

export const rollCampaignDice = onCall({
  region: "us-central1",
  maxInstances: 60
}, async request => {
  const userId = request.auth?.uid;
  if (!userId) throw new HttpsError("unauthenticated", "Entre na sua conta para rolar dados.");
  const campaignId = marketSafeId(request.data?.campaignId, "Campanha");
  const count = Number(request.data?.count ?? 1);
  const modifier = Number(request.data?.modifier ?? 0);
  const reason = String(request.data?.reason || "").trim().slice(0, 200);
  const visibility = request.data?.visibility === "gm" ? "gm" : "campaign";
  const presetId = request.data?.presetId
    ? marketSafeId(request.data.presetId, "Dado")
    : null;
  if (!Number.isSafeInteger(count) || count < 1 || count > 100) {
    throw new HttpsError("invalid-argument", "Quantidade de dados deve ser de 1 a 100.");
  }
  if (!Number.isSafeInteger(modifier) || modifier < -100000 || modifier > 100000) {
    throw new HttpsError("invalid-argument", "Modificador inválido.");
  }
  const campaignRef = db.collection("campaigns").doc(campaignId);
  const rollRef = campaignRef.collection("sharedRolls").doc();
  try {
    const [campaignSnap, memberSnap] = await Promise.all([
      campaignRef.get(),
      campaignRef.collection("members").doc(userId).get()
    ]);
    if (!campaignSnap.exists || campaignSnap.data().status === "archived") {
      throw new HttpsError("not-found", "Campanha não encontrada ou arquivada.");
    }
    const campaign = campaignSnap.data();
    if (campaign.ownerId !== userId &&
        (!memberSnap.exists || memberSnap.data().status !== "active" || memberSnap.data().userId !== userId)) {
      throw new HttpsError("permission-denied", "Você não é membro ativo desta campanha.");
    }
    const role = campaign.ownerId === userId ? "owner" : memberSnap.data().role;
    if (role === "spectator") {
      throw new HttpsError("permission-denied", "Espectadores não podem realizar rolagens.");
    }
    if (visibility === "gm" && !["owner", "gm", "co_gm"].includes(role)) {
      throw new HttpsError("permission-denied", "Somente mestres podem criar rolagens secretas.");
    }
    let preset = null;
    if (presetId) {
      const presetSnap = await db.collection("campaignDice").doc(presetId).get();
      if (!presetSnap.exists) throw new HttpsError("not-found", "Dado personalizado não encontrado.");
      preset = { ...presetSnap.data(), id: presetSnap.id };
      if (preset.campaignId !== campaignId) {
        throw new HttpsError("permission-denied", "Este dado pertence a outra campanha.");
      }
      if (preset.visibility === "gm" && !["owner", "gm", "co_gm"].includes(role)) {
        throw new HttpsError("permission-denied", "Este dado é exclusivo dos mestres.");
      }
    }
    let result;
    try {
      result = rollCampaignDiceResult({
        count,
        modifier,
        sides: request.data?.sides ?? 20,
        preset
      }, { randomInt });
    } catch (error) {
      throw new HttpsError("invalid-argument", error.message);
    }
    const record = {
      id: rollRef.id,
      campaignId,
      ownerId: campaign.ownerId,
      userId,
      userDisplayName: String(request.auth.token.name || "").slice(0, 80),
      presetId,
      dieName: result.dieName,
      count: result.count,
      sides: result.sides,
      modifier: result.modifier,
      faces: result.faces,
      details: result.details,
      rawTotal: result.rawTotal,
      total: result.total,
      criticalCount: result.criticalCount,
      failureCount: result.failureCount,
      reason,
      visibility,
      formula: result.formula,
      createdAt: FieldValue.serverTimestamp()
    };
    await rollRef.create(record);
    return {
      rollId: rollRef.id,
      count: result.count,
      sides: result.sides,
      dieName: result.dieName,
      faces: result.faces,
      details: result.details,
      rawTotal: result.rawTotal,
      modifier: result.modifier,
      total: result.total,
      criticalCount: result.criticalCount,
      failureCount: result.failureCount,
      formula: result.formula
    };
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Não foi possível registrar a rolagem.");
  }
});

export const createCampaignInvitation = onCall({
  region: "us-central1",
  maxInstances: 30
}, async request => {
  const actorId = request.auth?.uid;
  if (!actorId) throw new HttpsError("unauthenticated", "Entre na sua conta para criar convites.");
  const campaignId = marketSafeId(request.data?.campaignId, "Campanha");
  const token = createInviteToken();
  const tokenHash = hashInviteToken(token);
  const invitationRef = db.collection("campaigns").doc(campaignId)
    .collection("invitations").doc();
  const lookupRef = db.collection("campaignInviteLookups").doc(tokenHash);
  try {
    const result = await db.runTransaction(async transaction => {
      const { campaign, role } = await getCampaignMarketMember(transaction, campaignId, actorId);
      if (!["owner", "gm", "co_gm"].includes(role)) {
        throw new HttpsError("permission-denied", "Somente a equipe de mestres pode criar convites.");
      }
      let normalized;
      try {
        normalized = normalizeInviteRequest(request.data, {
          campaignId,
          ownerId: campaign.ownerId,
          createdBy: actorId,
          actorRole: role,
          now: Date.now()
        });
      } catch (error) {
        throw new HttpsError("invalid-argument", error.message);
      }
      const invitation = {
        id: invitationRef.id,
        campaignId,
        ownerId: campaign.ownerId,
        createdBy: actorId,
        role: normalized.role,
        tokenHash,
        status: "active",
        uses: 0,
        maxUses: normalized.maxUses,
        expiresAt: new Date(normalized.expiresAt),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      };
      transaction.create(invitationRef, invitation);
      transaction.create(lookupRef, {
        campaignId,
        invitationId: invitationRef.id,
        createdAt: FieldValue.serverTimestamp()
      });
      return {
        invitationId: invitationRef.id,
        token,
        role: normalized.role,
        maxUses: normalized.maxUses,
        expiresAt: normalized.expiresAt
      };
    });
    return result;
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Não foi possível criar o convite.");
  }
});

export const acceptCampaignInvitation = onCall({
  region: "us-central1",
  maxInstances: 50
}, async request => {
  const userId = request.auth?.uid;
  if (!userId) throw new HttpsError("unauthenticated", "Entre na sua conta para aceitar um convite.");
  const token = String(request.data?.token || "").trim();
  let tokenHash;
  try {
    tokenHash = hashInviteToken(token);
  } catch {
    throw new HttpsError("invalid-argument", "Código de convite inválido.");
  }
  const lookupRef = db.collection("campaignInviteLookups").doc(tokenHash);
  try {
    return await db.runTransaction(async transaction => {
      const lookupSnap = await transaction.get(lookupRef);
      if (!lookupSnap.exists) throw new HttpsError("not-found", "Convite não encontrado.");
      const lookup = lookupSnap.data();
      const campaignId = marketSafeId(lookup.campaignId, "Campanha");
      const invitationId = marketSafeId(lookup.invitationId, "Convite");
      const campaignRef = db.collection("campaigns").doc(campaignId);
      const invitationRef = campaignRef.collection("invitations").doc(invitationId);
      const memberRef = campaignRef.collection("members").doc(userId);
      const [campaignSnap, invitationSnap, memberSnap] = await Promise.all([
        transaction.get(campaignRef),
        transaction.get(invitationRef),
        transaction.get(memberRef)
      ]);
      if (!campaignSnap.exists || campaignSnap.data().status === "archived") {
        throw new HttpsError("not-found", "Campanha não encontrada ou arquivada.");
      }
      if (!invitationSnap.exists) throw new HttpsError("not-found", "Convite não encontrado.");
      let consumed;
      try {
        consumed = validateInviteRecord(invitationSnap.data(), token, Date.now());
      } catch (error) {
        throw new HttpsError("failed-precondition", error.message);
      }
      if (consumed.campaignId !== campaignId || consumed.id !== invitationId) {
        throw new HttpsError("permission-denied", "O convite não corresponde à campanha.");
      }
      if (memberSnap.exists) {
        const current = memberSnap.data();
        if (current.status === "active") {
          throw new HttpsError("already-exists", "Você já participa desta campanha.");
        }
        if (current.status === "suspended") {
          throw new HttpsError("permission-denied", "Sua participação nesta campanha está suspensa.");
        }
        if (current.role === "owner") {
          throw new HttpsError("permission-denied", "O proprietário não pode entrar por convite.");
        }
      }
      const campaign = campaignSnap.data();
      transaction.set(memberRef, {
        campaignId,
        ownerId: campaign.ownerId,
        userId,
        role: consumed.role,
        status: "active",
        invitationId,
        createdAt: memberSnap.exists && memberSnap.data().createdAt
          ? memberSnap.data().createdAt
          : FieldValue.serverTimestamp(),
        joinedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });
      transaction.update(invitationRef, {
        uses: consumed.uses,
        status: consumed.status,
        updatedAt: FieldValue.serverTimestamp()
      });
      if (consumed.status === "exhausted") transaction.delete(lookupRef);
      return {
        campaignId,
        campaignName: campaign.name || "",
        role: consumed.role,
        status: "active"
      };
    });
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Não foi possível aceitar o convite.");
  }
});

export const revokeCampaignInvitation = onCall({
  region: "us-central1",
  maxInstances: 30
}, async request => {
  const actorId = request.auth?.uid;
  if (!actorId) throw new HttpsError("unauthenticated", "Entre na sua conta.");
  const campaignId = marketSafeId(request.data?.campaignId, "Campanha");
  const invitationId = marketSafeId(request.data?.invitationId, "Convite");
  const campaignRef = db.collection("campaigns").doc(campaignId);
  const invitationRef = campaignRef.collection("invitations").doc(invitationId);
  try {
    return await db.runTransaction(async transaction => {
      const { role } = await getCampaignMarketMember(transaction, campaignId, actorId);
      if (!["owner", "gm", "co_gm"].includes(role)) {
        throw new HttpsError("permission-denied", "Somente a equipe de mestres pode revogar convites.");
      }
      const snapshot = await transaction.get(invitationRef);
      if (!snapshot.exists) throw new HttpsError("not-found", "Convite não encontrado.");
      const invitation = snapshot.data();
      if (role !== "owner" && invitation.createdBy !== actorId) {
        throw new HttpsError("permission-denied", "Você só pode revogar convites criados por você.");
      }
      if (invitation.status !== "active") {
        throw new HttpsError("failed-precondition", "Este convite não está ativo.");
      }
      const lookupRef = db.collection("campaignInviteLookups").doc(invitation.tokenHash);
      transaction.update(invitationRef, {
        status: "revoked",
        revokedBy: actorId,
        revokedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });
      transaction.delete(lookupRef);
      return { invitationId, status: "revoked" };
    });
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Não foi possível revogar o convite.");
  }
});

export const updateCampaignMember = onCall({
  region: "us-central1",
  maxInstances: 30
}, async request => {
  const actorId = request.auth?.uid;
  if (!actorId) throw new HttpsError("unauthenticated", "Entre na sua conta.");
  const campaignId = marketSafeId(request.data?.campaignId, "Campanha");
  const targetId = marketSafeId(request.data?.targetId, "Membro");
  const action = request.data?.action;
  const targetRole = request.data?.role;
  const campaignRef = db.collection("campaigns").doc(campaignId);
  const targetRef = campaignRef.collection("members").doc(targetId);
  try {
    return await db.runTransaction(async transaction => {
      const { campaign, role } = await getCampaignMarketMember(transaction, campaignId, actorId);
      const targetSnap = await transaction.get(targetRef);
      if (!targetSnap.exists) throw new HttpsError("not-found", "Membro não encontrado.");
      const target = targetSnap.data();
      if (target.userId !== targetId || target.role === "owner" || targetId === campaign.ownerId) {
        throw new HttpsError("permission-denied", "O proprietário não pode ser alterado.");
      }
      if (!["owner", "gm", "co_gm"].includes(role)) {
        throw new HttpsError("permission-denied", "Você não pode administrar membros.");
      }
      const targetIsManager = ["owner", "gm", "co_gm"].includes(target.role);
      if (role !== "owner" && targetIsManager) {
        throw new HttpsError("permission-denied", "Somente o proprietário pode alterar outros mestres.");
      }
      const updates = { updatedAt: FieldValue.serverTimestamp() };
      if (action === "role") {
        if (!["gm", "co_gm", "player", "spectator"].includes(targetRole)) {
          throw new HttpsError("invalid-argument", "Cargo inválido.");
        }
        if (role !== "owner" && !["player", "spectator"].includes(targetRole)) {
          throw new HttpsError("permission-denied", "Somente o proprietário pode promover mestres.");
        }
        updates.role = targetRole;
      } else if (action === "suspend") {
        updates.status = "suspended";
        updates.suspendedBy = actorId;
        updates.suspendedAt = FieldValue.serverTimestamp();
      } else if (action === "activate") {
        updates.status = "active";
        updates.activatedBy = actorId;
        updates.activatedAt = FieldValue.serverTimestamp();
      } else if (action === "remove") {
        updates.status = "removed";
        updates.removedBy = actorId;
        updates.removedAt = FieldValue.serverTimestamp();
      } else {
        throw new HttpsError("invalid-argument", "Ação de membro inválida.");
      }
      transaction.update(targetRef, updates);
      return { userId: targetId, role: updates.role || target.role, status: updates.status || target.status };
    });
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Não foi possível atualizar o membro.");
  }
});


export const saveCampaignNPCBrain = onCall({
  region: "us-central1",
  maxInstances: 20
}, async request => {
  const actorId = request.auth?.uid;
  if (!actorId) throw new HttpsError("unauthenticated", "Entre na sua conta.");
  const campaignId = marketSafeId(request.data?.campaignId, "Campanha");
  const npcId = marketSafeId(request.data?.npcId, "NPC");
  const campaignRef = db.collection("campaigns").doc(campaignId);
  const npcRef = db.collection("npcs").doc(npcId);
  const brainRef = campaignRef.collection("npcBrains").doc(npcId);
  try {
    return await db.runTransaction(async transaction => {
      const { campaign, role } = await getCampaignMarketMember(transaction, campaignId, actorId);
      if (!["owner", "gm", "co_gm"].includes(role)) {
        throw new HttpsError("permission-denied", "Somente mestres podem editar o comportamento de NPCs.");
      }
      const [npcSnap, existingSnap] = await Promise.all([
        transaction.get(npcRef),
        transaction.get(brainRef)
      ]);
      if (!npcSnap.exists || npcSnap.data().campaignId !== campaignId) {
        throw new HttpsError("not-found", "NPC não encontrado nesta campanha.");
      }
      const npc = npcSnap.data();
      let brain;
      try {
        brain = createNPCBrain({
          ...(request.data.brain || {}),
          npcId,
          name: npc.name || npc.title || "NPC",
          updatedAt: FieldValue.serverTimestamp()
        });
      } catch (error) {
        throw new HttpsError("invalid-argument", error.message);
      }
      const record = {
        id: npcId,
        npcId,
        campaignId,
        ownerId: campaign.ownerId,
        createdBy: existingSnap.exists ? existingSnap.data().createdBy : actorId,
        brain,
        createdAt: existingSnap.exists && existingSnap.data().createdAt
          ? existingSnap.data().createdAt
          : FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      };
      transaction.set(brainRef, record);
      return { npcId, name: brain.name, memories: brain.memories.length, relationships: brain.relationships.length };
    });
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Não foi possível salvar o comportamento do NPC.");
  }
});


export const finalizeCampaignFileUpload = onCall({
  region: "us-central1",
  maxInstances: 30
}, async request => {
  const actorId = request.auth?.uid;
  if (!actorId) throw new HttpsError("unauthenticated", "Entre na sua conta.");
  const campaignId = marketSafeId(request.data?.campaignId, "Campanha");
  const fileId = marketSafeId(request.data?.fileId, "Arquivo");
  const fileRef = db.collection("campaignFiles").doc(fileId);
  try {
    const fileSnapshot = await fileRef.get();
    if (!fileSnapshot.exists) throw new HttpsError("not-found", "Registro do arquivo não encontrado.");
    const fileRecord = fileSnapshot.data();
    if (fileRecord.campaignId !== campaignId || fileRecord.uploaderId !== actorId) {
      throw new HttpsError("permission-denied", "Este arquivo não pertence ao usuário ou campanha.");
    }
    if (fileRecord.status !== "uploading") {
      throw new HttpsError("failed-precondition", "O arquivo não está aguardando confirmação.");
    }
    const expectedPath = `campaigns/${campaignId}/${fileId}/${fileRecord.name}`;
    if (fileRecord.path !== expectedPath) {
      throw new HttpsError("failed-precondition", "O caminho do arquivo não é válido.");
    }
    const storedFile = getStorage().bucket().file(expectedPath);
    const [metadata] = await storedFile.getMetadata();
    const actualSize = Number(metadata.size);
    const custom = metadata.metadata || {};
    if (!Number.isSafeInteger(actualSize) || actualSize !== Number(fileRecord.size) ||
        metadata.contentType !== fileRecord.contentType ||
        custom.fileId !== fileId || custom.campaignId !== campaignId ||
        custom.uploaderId !== actorId) {
      throw new HttpsError("failed-precondition", "O arquivo armazenado não corresponde aos metadados enviados.");
    }
    const contentType = String(metadata.contentType || "");
    const imageTypes = ["image/png", "image/jpeg", "image/webp", "image/gif"];
    const documentTypes = ["application/pdf", "text/plain", "application/json"];
    const mediaTypes = ["audio/mpeg", "audio/ogg", "audio/wav", "audio/webm", "video/mp4", "video/webm"];
    const allowed = imageTypes.includes(contentType) || documentTypes.includes(contentType) || mediaTypes.includes(contentType);
    const maxSize = imageTypes.includes(contentType) ? 10 * 1024 * 1024
      : documentTypes.includes(contentType) ? 15 * 1024 * 1024
      : 25 * 1024 * 1024;
    if (!allowed || actualSize <= 0 || actualSize > maxSize) {
      throw new HttpsError("invalid-argument", "Formato ou tamanho de arquivo não permitido.");
    }
    await db.runTransaction(async transaction => {
      const { role } = await getCampaignMarketMember(transaction, campaignId, actorId);
      const fresh = await transaction.get(fileRef);
      if (!fresh.exists || fresh.data().status !== "uploading" ||
          fresh.data().uploaderId !== actorId || fresh.data().path !== expectedPath) {
        throw new HttpsError("aborted", "O registro do arquivo mudou durante a validação.");
      }
      if (fresh.data().visibility === "gm" && !["owner", "gm", "co_gm"].includes(role)) {
        throw new HttpsError("permission-denied", "Somente mestres podem publicar arquivos privados.");
      }
      transaction.update(fileRef, {
        status: "ready",
        verifiedContentType: contentType,
        verifiedSize: actualSize,
        updatedAt: FieldValue.serverTimestamp()
      });
    });
    return { fileId, status: "ready", size: actualSize, contentType };
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    if (error.code === 404 || error.code === "storage/object-not-found") {
      throw new HttpsError("not-found", "Arquivo não encontrado no Storage. O envio pode não ter terminado.");
    }
    throw new HttpsError("internal", "Não foi possível validar e finalizar o arquivo.");
  }
});
