import test from "node:test";
import assert from "node:assert/strict";
import { applyQuestRewardBundle } from "../src/progression/reward-engine.js";

function completedQuest(rewards) {
  return {
    id: "quest-1",
    campaignId: "campaign-1",
    status: "completed",
    rewardClaimed: false,
    rewards
  };
}

test("quest rewards grant XP, currencies, items, rank and custom records", () => {
  const result = applyQuestRewardBundle(
    completedQuest([
      { type: "xp", amount: 250, name: "Experience" },
      { type: "currency", amount: 40, currency: "gold", name: "Gold" },
      { type: "item", amount: 2, itemId: "potion", name: "Healing Potion" },
      { type: "rank", amount: 0, rank: "A", name: "Rank A" },
      { type: "custom", amount: 1, name: "Ancient Key", description: "A special reward." }
    ]),
    {
      balances: { gold: 10 },
      items: [{ itemId: "potion", name: "Healing Potion", quantity: 1 }],
      auctionEscrow: {}
    },
    { experience: 100, rank: "B" },
    { campaignId: "campaign-1", characterId: "character-1", ownerId: "player-1", now: 500 }
  );

  assert.equal(result.portfolio.balances.gold, 50);
  assert.equal(result.portfolio.items[0].quantity, 3);
  assert.equal(result.progression.experience, 350);
  assert.equal(result.progression.rank, "A");
  assert.equal(result.quest.rewardClaimed, true);
  assert.equal(result.grant.experience, 250);
  assert.equal(result.grant.items[0].quantity, 2);
  assert.equal(result.grant.custom[0].name, "Ancient Key");
});

test("quest reward bundle rejects incomplete or already claimed quests", () => {
  assert.throws(() => applyQuestRewardBundle({
    ...completedQuest([]), status: "active"
  }, {}, {}, { campaignId: "campaign-1" }), /concluída/);
  assert.throws(() => applyQuestRewardBundle({
    ...completedQuest([]), rewardClaimed: true
  }, {}, {}, { campaignId: "campaign-1" }), /já foram reivindicadas/);
});

test("quest rewards preserve auction escrow and do not spend reserved currency", () => {
  const result = applyQuestRewardBundle(
    completedQuest([{ type: "currency", amount: 25, currency: "gold" }]),
    {
      balances: { gold: 100 },
      items: [],
      auctionEscrow: { auctionA: { currency: "gold", amount: 90 } }
    },
    {},
    { campaignId: "campaign-1" }
  );
  assert.equal(result.portfolio.balances.gold, 125);
  assert.equal(result.portfolio.auctionEscrow.auctionA.amount, 90);
  assert.throws(() => applyQuestRewardBundle(
    completedQuest([{ type: "currency", amount: 1000000000, currency: "gold" }]),
    {
      balances: { gold: 100 },
      items: [],
      auctionEscrow: { auctionA: { currency: "gold", amount: 200 } }
    },
    {},
    { campaignId: "campaign-1" }
  ), /reservas/);
});

test("quest rewards reject unsafe identifiers and overflows without partial mutation", () => {
  const wallet = { balances: { gold: 5 }, items: [] };
  assert.throws(() => applyQuestRewardBundle(
    completedQuest([{ type: "currency", amount: 10, currency: "../gold" }]),
    wallet,
    {},
    { campaignId: "campaign-1" }
  ));
  assert.throws(() => applyQuestRewardBundle(
    completedQuest([{ type: "xp", amount: 10 }]),
    {},
    { experience: 1000000000 },
    { campaignId: "campaign-1" }
  ), /Experiência total/);
  assert.equal(wallet.balances.gold, 5);
});
