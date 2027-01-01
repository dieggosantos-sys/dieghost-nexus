import test from "node:test";
import assert from "node:assert/strict";
import {
  applyShopPurchase,
  applyShopPurchaseToPortfolio,
  createAuction,
  createShop,
  createTradeOffer,
  placeAuctionBid,
  quoteShopPurchase,
  restockShop,
  settleAuction,
  settleTradeOffer,
  transitionTradeOffer
} from "../src/economy/market-engine.js";

function shop() {
  return createShop({
    id: "shop-1",
    campaignId: "campaign-1",
    ownerId: "owner-1",
    createdBy: "gm-1",
    name: "Blacksmith",
    bargainingEnabled: true,
    maxDiscountBasisPoints: 1500,
    items: [
      {
        itemId: "sword",
        name: "Iron Sword",
        quantity: 1,
        unitPrice: { gold: 100 },
        stock: 4,
        maxStock: 10,
        restockAmount: 2,
        restockHours: 24
      }
    ]
  });
}

test("shop purchases combine duplicate lines and calculate bounded bargaining discounts", () => {
  const quote = quoteShopPurchase(shop(), { gold: 500 }, [
    { itemId: "sword", quantity: 1 },
    { itemId: "sword", quantity: 1 }
  ], { discountBasisPoints: 1000 });
  assert.equal(quote.lines.length, 1);
  assert.equal(quote.lines[0].quantity, 2);
  assert.equal(quote.total.gold, 180);
});

test("shop purchase is immutable and prevents partial stock or wallet changes", () => {
  const original = shop();
  const result = applyShopPurchase(original, { gold: 500 }, [
    { itemId: "sword", quantity: 2 }
  ], { buyerId: "player-1", discountBasisPoints: 500, receiptId: "receipt-1" });
  assert.equal(result.wallet.gold, 310);
  assert.equal(result.shop.items[0].stock, 2);
  assert.equal(original.items[0].stock, 4);
  assert.equal(result.receipt.buyerId, "player-1");
  assert.throws(() => applyShopPurchase(original, { gold: 10 }, [
    { itemId: "sword", quantity: 1 }
  ], { buyerId: "player-1" }), /Saldo insuficiente/);
  assert.equal(original.items[0].stock, 4);
});

test("shop rejects unavailable stock, disabled items and unapproved discounts", () => {
  const value = shop();
  assert.throws(() => quoteShopPurchase(value, { gold: 1000 }, [
    { itemId: "sword", quantity: 99 }
  ]), /Estoque insuficiente/);
  assert.throws(() => quoteShopPurchase(value, { gold: 1000 }, [
    { itemId: "missing", quantity: 1 }
  ]), /não disponível/);
  assert.throws(() => quoteShopPurchase({
    ...value,
    bargainingEnabled: false
  }, { gold: 1000 }, [{ itemId: "sword", quantity: 1 }], {
    discountBasisPoints: 100
  }), /Barganha/);
});

test("automatic shop restock respects intervals and maximum stock", () => {
  const value = { ...shop(), lastRestockAt: 1000 };
  const after = restockShop(value, { now: 1000 + 24 * 3600000 });
  assert.equal(after.items[0].stock, 6);
  const full = restockShop({ ...value, items: [{ ...value.items[0], stock: 9 }] }, {
    now: 1000 + 48 * 3600000
  });
  assert.equal(full.items[0].stock, 10);
});

test("trade offers can only be accepted, declined or cancelled by the proper party", () => {
  const offer = createTradeOffer({
    id: "trade-1",
    campaignId: "campaign-1",
    ownerId: "owner-1",
    makerId: "player-1",
    targetId: "player-2",
    offeredItems: [{ itemId: "potion", name: "Potion", quantity: 2 }],
    requestedItems: [{ itemId: "gem", name: "Gem", quantity: 1 }],
    offeredCurrency: { gold: 5 },
    requestedCurrency: { gold: 3 },
    expiresAt: 2000,
    now: 1000
  });
  assert.throws(() => transitionTradeOffer(offer, "player-1", "accept", 1100));
  assert.throws(() => transitionTradeOffer(offer, "player-3", "decline", 1100));
  assert.equal(transitionTradeOffer(offer, "player-2", "accept", 1100).status, "accepted");
  assert.equal(transitionTradeOffer(offer, "player-2", "decline", 1100).status, "declined");
  assert.equal(transitionTradeOffer(offer, "player-1", "cancel", 1100).status, "cancelled");
  assert.equal(transitionTradeOffer(offer, "player-2", "accept", 2500).status, "expired");
});

test("auctions enforce start bid, increments, seller restrictions and settlement", () => {
  const auction = createAuction({
    id: "auction-1",
    campaignId: "campaign-1",
    ownerId: "owner-1",
    sellerId: "player-1",
    itemId: "rare-sword",
    itemName: "Rare Sword",
    currency: "gold",
    startPrice: 100,
    minimumIncrement: 10,
    endsAt: 10000,
    now: 1000
  });
  assert.throws(() => placeAuctionBid(auction, "player-1", 100, 2000));
  assert.throws(() => placeAuctionBid(auction, "player-2", 99, 2000));
  const bid1 = placeAuctionBid(auction, "player-2", 100, 2000);
  assert.throws(() => placeAuctionBid(bid1, "player-3", 109, 3000));
  const bid2 = placeAuctionBid(bid1, "player-3", 120, 3000);
  assert.equal(bid2.highestBidderId, "player-3");
  const sold = settleAuction(bid2, 11000);
  assert.equal(sold.status, "sold");
  assert.equal(sold.finalPrice, 120);
  assert.equal(sold.winnerId, "player-3");
  const unsold = settleAuction(auction, 11000);
  assert.equal(unsold.status, "unsold");
});

test("accepted trade transfers both portfolios atomically without partial mutations", () => {
  const offer = createTradeOffer({
    id: "trade-settlement",
    campaignId: "campaign-1",
    ownerId: "owner-1",
    makerId: "player-1",
    targetId: "player-2",
    offeredItems: [{ itemId: "potion", name: "Potion", quantity: 2 }],
    requestedItems: [{ itemId: "gem", name: "Gem", quantity: 1 }],
    offeredCurrency: { gold: 10 },
    requestedCurrency: { gold: 3 },
    expiresAt: 9000,
    now: 1000
  });
  const maker = {
    balances: { gold: 20 },
    items: [{ itemId: "potion", name: "Potion", quantity: 4 }]
  };
  const target = {
    balances: { gold: 10 },
    items: [{ itemId: "gem", name: "Gem", quantity: 2 }]
  };
  const result = settleTradeOffer(offer, maker, target, 2000);
  assert.equal(result.offer.status, "accepted");
  assert.equal(result.makerPortfolio.balances.gold, 13);
  assert.equal(result.targetPortfolio.balances.gold, 17);
  assert.equal(result.makerPortfolio.items[0].itemId, "potion");
  assert.equal(result.makerPortfolio.items.find(item=>item.itemId==="gem").quantity, 1);
  assert.equal(result.targetPortfolio.items.find(item=>item.itemId==="potion").quantity, 2);
  assert.equal(result.targetPortfolio.items[0].itemId, "potion");
  assert.equal(maker.balances.gold, 20);
  assert.equal(maker.items[0].quantity, 4);
});

test("trade settlement aborts both sides when either participant lacks offered assets", () => {
  const offer = createTradeOffer({
    id: "trade-insufficient",
    campaignId: "campaign-1",
    ownerId: "owner-1",
    makerId: "player-1",
    targetId: "player-2",
    offeredItems: [{ itemId: "potion", name: "Potion", quantity: 2 }],
    requestedItems: [{ itemId: "gem", name: "Gem", quantity: 1 }],
    offeredCurrency: { gold: 10 },
    requestedCurrency: { gold: 3 },
    expiresAt: 9000,
    now: 1000
  });
  assert.throws(() => settleTradeOffer(
    offer,
    { balances: { gold: 20 }, items: [{ itemId: "potion", name: "Potion", quantity: 2 }] },
    { balances: { gold: 0 }, items: [] },
    2000
  ), /insuficiente/);
  assert.throws(() => settleTradeOffer(offer, {}, {}, 10000), /expirou/);
});

test("shop purchase adds purchased items to the player portfolio", () => {
  const result = applyShopPurchaseToPortfolio(shop(), {
    balances: { gold: 500 },
    items: [{ itemId: "herb", name: "Herb", quantity: 3 }]
  }, [{ itemId: "sword", quantity: 1 }], {
    buyerId: "player-1",
    discountBasisPoints: 0
  });
  assert.equal(result.portfolio.balances.gold, 400);
  assert.equal(result.portfolio.items.find(item=>item.itemId==="herb").quantity, 3);
  assert.equal(result.portfolio.items.find(item=>item.itemId==="sword").quantity, 1);
  assert.equal(result.shop.items[0].stock, 3);
});
