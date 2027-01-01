export const MARKET_LIMITS = Object.freeze({
  stockEntries: 500,
  transactionLines: 100,
  tradeLines: 40,
  auctionDurationDays: 30,
  discountBasisPoints: 5000,
  currencyTypes: 20
});

function safeId(value, field) {
  if (typeof value !== "string" || !value.trim() || value.length > 128 ||
      /[/.#?\[\]]/.test(value)) throw new TypeError(`${field} inválido.`);
  return value.trim();
}
function text(value, max = 120) {
  return String(value ?? "").normalize("NFKC").trim().slice(0, max);
}
function amount(value, field, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < min || number > max) {
    throw new RangeError(`${field} inválido.`);
  }
  return number;
}
function normalizeWallet(input = {}) {
  const entries = Object.entries(input);
  if (entries.length > MARKET_LIMITS.currencyTypes) throw new RangeError("Tipos de moeda demais.");
  return Object.fromEntries(entries.map(([currency, balance]) => [
    safeId(currency, "Moeda"),
    amount(balance, "Saldo")
  ]));
}
function normalizePrice(input = {}) {
  const entries = Object.entries(input);
  if (!entries.length || entries.length > MARKET_LIMITS.currencyTypes) {
    throw new RangeError("Informe pelo menos uma moeda para o preço.");
  }
  return Object.fromEntries(entries.map(([currency, value]) => [
    safeId(currency, "Moeda"),
    amount(value, "Preço")
  ]));
}
function normalizeItem(input = {}) {
  return {
    itemId: safeId(input.itemId, "Item"),
    name: text(input.name, 100),
    quantity: amount(input.quantity, "Quantidade", { min: 1, max: 1000000 }),
    unitPrice: normalizePrice(input.unitPrice),
    stock: amount(input.stock, "Estoque", { max: 1000000 }),
    maxStock: input.maxStock == null ? null : amount(input.maxStock, "Estoque máximo", { max: 1000000 }),
    restockAmount: input.restockAmount == null ? 0 : amount(input.restockAmount, "Reposição", { max: 1000000 }),
    restockHours: input.restockHours == null ? 0 : amount(input.restockHours, "Intervalo de reposição", { max: 8760 }),
    category: text(input.category, 60),
    description: text(input.description, 500),
    enabled: input.enabled !== false
  };
}

export function createShop(input = {}) {
  const shopId = safeId(input.id, "Loja");
  const campaignId = safeId(input.campaignId, "Campanha");
  const ownerId = safeId(input.ownerId, "Proprietário");
  const items = Array.isArray(input.items) ? input.items.slice(0, MARKET_LIMITS.stockEntries).map(normalizeItem) : [];
  if (new Set(items.map(item => item.itemId)).size !== items.length) {
    throw new Error("A loja contém IDs de itens duplicados.");
  }
  const discountBasisPoints = amount(input.maxDiscountBasisPoints ?? 0, "Desconto máximo", {
    max: MARKET_LIMITS.discountBasisPoints
  });
  return {
    id: shopId,
    campaignId,
    ownerId,
    createdBy: safeId(input.createdBy, "Criador"),
    name: text(input.name, 100) || "Loja sem nome",
    description: text(input.description, 1000),
    location: text(input.location, 100),
    visibility: input.visibility === "gm" ? "gm" : "campaign",
    maxDiscountBasisPoints: discountBasisPoints,
    bargainingEnabled: input.bargainingEnabled === true,
    items,
    active: input.active !== false,
    createdAt: input.createdAt ?? null,
    updatedAt: input.updatedAt ?? null
  };
}

export function quoteShopPurchase(shop, walletInput, requestedLines, options = {}) {
  if (!shop?.active) throw new Error("Esta loja está fechada.");
  if (!Array.isArray(requestedLines) || !requestedLines.length ||
      requestedLines.length > MARKET_LIMITS.transactionLines) {
    throw new RangeError("A compra precisa conter de 1 a 100 linhas.");
  }
  const wallet = normalizeWallet(walletInput);
  const discount = amount(options.discountBasisPoints ?? 0, "Desconto aplicado", {
    max: shop.maxDiscountBasisPoints
  });
  if (discount && !shop.bargainingEnabled) throw new Error("Barganha não está habilitada nesta loja.");
  const combined = new Map();
  for (const line of requestedLines) {
    const itemId = safeId(line.itemId, "Item");
    const quantity = amount(line.quantity, "Quantidade", { min: 1, max: 1000000 });
    combined.set(itemId, (combined.get(itemId) || 0) + quantity);
  }
  const lines = [];
  const total = {};
  for (const [itemId, quantity] of combined) {
    const item = shop.items.find(entry => entry.itemId === itemId);
    if (!item || !item.enabled) throw new Error("Item não disponível nesta loja.");
    if (item.stock < quantity) throw new Error(`Estoque insuficiente para ${item.name}.`);
    const lineTotal = {};
    for (const [currency, unitPrice] of Object.entries(item.unitPrice)) {
      const gross = unitPrice * quantity;
      if (!Number.isSafeInteger(gross)) throw new RangeError("Valor total excede limite seguro.");
      const net = Math.ceil(gross * (10000 - discount) / 10000);
      lineTotal[currency] = net;
      total[currency] = (total[currency] || 0) + net;
      if (!Number.isSafeInteger(total[currency])) throw new RangeError("Total da compra excede limite seguro.");
    }
    lines.push({ itemId, name: item.name, quantity, unitPrice: item.unitPrice, total: lineTotal });
  }
  const reservedCurrency = options.reservedCurrency && typeof options.reservedCurrency === "object"
    ? options.reservedCurrency : {};
  for (const [currency, due] of Object.entries(total)) {
    const reserved = amount(reservedCurrency[currency] ?? 0, "Valor reservado");
    const available = Math.max(0, (wallet[currency] || 0) - reserved);
    if (available < due) {
      throw new Error(`Saldo insuficiente de ${currency} após reservas. Necessário: ${due}; disponível: ${available}.`);
    }
  }
  return { lines, total, discountBasisPoints: discount };
}

export function applyShopPurchase(shop, walletInput, requestedLines, options = {}) {
  const quote = quoteShopPurchase(shop, walletInput, requestedLines, options);
  const wallet = normalizeWallet(walletInput);
  const nextWallet = { ...wallet };
  for (const [currency, due] of Object.entries(quote.total)) {
    nextWallet[currency] = (nextWallet[currency] || 0) - due;
  }
  const nextShop = {
    ...shop,
    items: shop.items.map(item => {
      const line = quote.lines.find(entry => entry.itemId === item.itemId);
      return line ? { ...item, stock: item.stock - line.quantity } : item;
    })
  };
  return {
    shop: nextShop,
    wallet: nextWallet,
    receipt: {
      id: options.receiptId ? safeId(options.receiptId, "Recibo") : null,
      shopId: shop.id,
      campaignId: shop.campaignId,
      buyerId: safeId(options.buyerId, "Comprador"),
      lines: quote.lines,
      total: quote.total,
      discountBasisPoints: quote.discountBasisPoints,
      createdAt: options.now ?? null
    }
  };
}

export function applyShopPurchaseToPortfolio(shop, portfolioInput, requestedLines, options = {}) {
  const portfolio = normalizePortfolio(portfolioInput);
  const reservedCurrency = reservedCurrencyTotals(portfolio.auctionEscrow);
  const purchase = applyShopPurchase(
    shop,
    portfolio.balances,
    requestedLines,
    { ...options, reservedCurrency }
  );
  const purchasedItems = purchase.receipt.lines.map(line => ({
    itemId: line.itemId,
    name: line.name,
    quantity: line.quantity
  }));
  const nextPortfolio = applyAssetLines(
    { ...portfolio, balances: purchase.wallet },
    purchasedItems,
    {},
    "credit"
  );
  return {
    shop: purchase.shop,
    portfolio: nextPortfolio,
    receipt: purchase.receipt
  };
}

export function restockShop(shop, options = {}) {
  if (!shop || !Array.isArray(shop.items)) throw new TypeError("Loja inválida.");
  const now = Number(options.now ?? Date.now());
  if (!Number.isFinite(now)) throw new TypeError("Data de reposição inválida.");
  const timestampValue = value => {
    if (value && typeof value.toMillis === "function") return value.toMillis();
    if (value instanceof Date) return value.getTime();
    const parsed = Number(value || 0);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const lastRestock = timestampValue(shop.lastRestockAt || shop.createdAt);
  const items = shop.items.map(item => {
    if (!item.restockHours || !item.restockAmount || item.maxStock == null) return item;
    const elapsedHours = Math.max(0, (now - timestampValue(item.lastRestockAt || lastRestock)) / 3600000);
    const cycles = Math.floor(elapsedHours / item.restockHours);
    if (!cycles) return item;
    const restored = Math.min(item.maxStock, item.stock + cycles * item.restockAmount);
    return { ...item, stock: restored, lastRestockAt: now };
  });
  const changed = items.some((item, index) => item !== shop.items[index]);
  return {
    ...shop,
    items,
    ...(changed ? { lastRestockAt: now } : {})
  };
}

function normalizeAssetLines(items = []) {
  if (!Array.isArray(items) || items.length > MARKET_LIMITS.tradeLines) {
    throw new RangeError("Oferta contém linhas demais.");
  }
  return items.map(item => ({
    itemId: safeId(item.itemId, "Item"),
    name: text(item.name, 100),
    quantity: amount(item.quantity, "Quantidade", { min: 1, max: 1000000 })
  }));
}

export function createTradeOffer(input = {}) {
  const makerId = safeId(input.makerId, "Remetente");
  const targetId = safeId(input.targetId, "Destinatário");
  if (makerId === targetId) throw new Error("Não é possível negociar consigo mesmo.");
  const expiresAt = Number(input.expiresAt);
  const now = Number(input.now ?? Date.now());
  if (!Number.isFinite(expiresAt) || expiresAt <= now ||
      expiresAt > now + MARKET_LIMITS.auctionDurationDays * 86400000) {
    throw new RangeError("A oferta precisa expirar em até 30 dias.");
  }
  return {
    id: safeId(input.id, "Oferta"),
    campaignId: safeId(input.campaignId, "Campanha"),
    ownerId: safeId(input.ownerId, "Proprietário"),
    makerId,
    targetId,
    offeredItems: normalizeAssetLines(input.offeredItems),
    requestedItems: normalizeAssetLines(input.requestedItems),
    offeredCurrency: normalizeWallet(input.offeredCurrency),
    requestedCurrency: normalizeWallet(input.requestedCurrency),
    note: text(input.note, 500),
    status: "pending",
    expiresAt,
    createdAt: input.createdAt ?? null,
    updatedAt: input.updatedAt ?? null
  };
}

function normalizePortfolio(input = {}) {
  const balances = normalizeWallet(input.balances || {});
  const itemsInput = Array.isArray(input.items) ? input.items : [];
  const items = new Map();
  for (const item of itemsInput) {
    const itemId = safeId(item.itemId, "Item");
    const quantity = amount(item.quantity, "Quantidade", { min: 1, max: 1000000 });
    const existing = items.get(itemId);
    items.set(itemId, {
      itemId,
      name: text(item.name, 100),
      quantity: (existing?.quantity || 0) + quantity
    });
  }
  const auctionEscrow = {};
  for (const [auctionId, reserve] of Object.entries(input.auctionEscrow || {})) {
    auctionEscrow[safeId(auctionId, "Leilão")] = {
      currency: safeId(reserve.currency, "Moeda reservada"),
      amount: amount(reserve.amount, "Valor reservado", { min: 1 })
    };
  }
  return { balances, items: [...items.values()], auctionEscrow };
}

function reservedCurrencyTotals(auctionEscrow = {}) {
  const totals = {};
  for (const reserve of Object.values(auctionEscrow)) {
    totals[reserve.currency] = (totals[reserve.currency] || 0) + reserve.amount;
    if (!Number.isSafeInteger(totals[reserve.currency])) {
      throw new RangeError("O valor reservado ultrapassa o limite seguro.");
    }
  }
  return totals;
}

function applyAssetLines(portfolioInput, itemLines, currencyInput, direction) {
  const portfolio = normalizePortfolio(portfolioInput);
  const items = new Map(portfolio.items.map(item => [item.itemId, { ...item }]));
  const balances = { ...portfolio.balances };
  if (direction === "debit") {
    for (const line of itemLines) {
      const current = items.get(line.itemId);
      if (!current || current.quantity < line.quantity) {
        throw new Error(`Quantidade insuficiente do item ${line.name || line.itemId}.`);
      }
    }
    for (const [currency, value] of Object.entries(currencyInput)) {
      const reserved = reservedCurrencyTotals(portfolio.auctionEscrow)[currency] || 0;
      if ((balances[currency] || 0) - reserved < value) {
        throw new Error(`Saldo disponível insuficiente de ${currency} para concluir a troca.`);
      }
    }
    for (const line of itemLines) {
      const current = items.get(line.itemId);
      current.quantity -= line.quantity;
      if (!current.quantity) items.delete(line.itemId);
    }
    for (const [currency, value] of Object.entries(currencyInput)) {
      balances[currency] = (balances[currency] || 0) - value;
    }
  } else {
    for (const line of itemLines) {
      const current = items.get(line.itemId);
      items.set(line.itemId, {
        itemId: line.itemId,
        name: line.name || current?.name || line.itemId,
        quantity: (current?.quantity || 0) + line.quantity
      });
    }
    for (const [currency, value] of Object.entries(currencyInput)) {
      balances[currency] = (balances[currency] || 0) + value;
      if (!Number.isSafeInteger(balances[currency])) {
        throw new RangeError("Saldo recebido excede o limite seguro.");
      }
    }
  }
  return { balances, items: [...items.values()], auctionEscrow: { ...portfolio.auctionEscrow } };
}

export function settleTradeOffer(offer, makerPortfolio, targetPortfolio, now = Date.now()) {
  if (!offer || offer.status !== "pending") throw new Error("Esta oferta não está mais pendente.");
  if (Number(offer.expiresAt) <= now) throw new Error("A oferta expirou.");
  const makerAfterDebit = applyAssetLines(
    makerPortfolio, offer.offeredItems, offer.offeredCurrency, "debit"
  );
  const targetAfterDebit = applyAssetLines(
    targetPortfolio, offer.requestedItems, offer.requestedCurrency, "debit"
  );
  const makerFinal = applyAssetLines(
    makerAfterDebit, offer.requestedItems, offer.requestedCurrency, "credit"
  );
  const targetFinal = applyAssetLines(
    targetAfterDebit, offer.offeredItems, offer.offeredCurrency, "credit"
  );
  return {
    makerPortfolio: makerFinal,
    targetPortfolio: targetFinal,
    offer: { ...offer, status: "accepted", acceptedAt: now, updatedAt: now }
  };
}

export function transitionTradeOffer(offer, actorId, action, now = Date.now()) {
  actorId = safeId(actorId, "Participante");
  if (!offer || offer.status !== "pending") throw new Error("Esta oferta não está mais pendente.");
  if (Number(offer.expiresAt) <= now) return { ...offer, status: "expired", updatedAt: now };
  if (action === "accept" && actorId === offer.targetId) {
    return { ...offer, status: "accepted", acceptedAt: now, updatedAt: now };
  }
  if (action === "cancel" && actorId === offer.makerId) {
    return { ...offer, status: "cancelled", updatedAt: now };
  }
  if (action === "decline" && actorId === offer.targetId) {
    return { ...offer, status: "declined", updatedAt: now };
  }
  throw new Error("Você não pode executar esta ação nesta oferta.");
}

export function createAuction(input = {}) {
  const sellerId = safeId(input.sellerId, "Vendedor");
  const startPrice = amount(input.startPrice, "Lance inicial", { min: 1 });
  const increment = amount(input.minimumIncrement ?? 1, "Incremento mínimo", { min: 1 });
  const endsAt = Number(input.endsAt);
  const now = Number(input.now ?? Date.now());
  if (!Number.isFinite(endsAt) || endsAt <= now ||
      endsAt > now + MARKET_LIMITS.auctionDurationDays * 86400000) {
    throw new RangeError("O leilão precisa terminar em até 30 dias.");
  }
  return {
    id: safeId(input.id, "Leilão"),
    campaignId: safeId(input.campaignId, "Campanha"),
    ownerId: safeId(input.ownerId, "Proprietário"),
    sellerId,
    itemId: safeId(input.itemId, "Item"),
    itemName: text(input.itemName, 100),
    quantity: amount(input.quantity ?? 1, "Quantidade", { min: 1, max: 1000000 }),
    currency: safeId(input.currency, "Moeda"),
    startPrice,
    minimumIncrement: increment,
    highestBid: startPrice - increment,
    highestBidderId: null,
    bidsCount: 0,
    endsAt,
    status: "open",
    createdAt: input.createdAt ?? null,
    updatedAt: input.updatedAt ?? null
  };
}

export function placeAuctionBid(auction, bidderId, bidAmount, now = Date.now()) {
  bidderId = safeId(bidderId, "Licitante");
  const bid = amount(bidAmount, "Lance", { min: 1 });
  if (!auction || auction.status !== "open") throw new Error("Leilão não está aberto.");
  if (now >= auction.endsAt) throw new Error("O prazo do leilão terminou.");
  if (bidderId === auction.sellerId) throw new Error("O vendedor não pode dar lances no próprio leilão.");
  const minimum = auction.highestBidderId
    ? auction.highestBid + auction.minimumIncrement
    : auction.startPrice;
  if (bid < minimum) throw new Error(`O próximo lance precisa ser de pelo menos ${minimum}.`);
  return {
    ...auction,
    highestBid: bid,
    highestBidderId: bidderId,
    bidsCount: auction.bidsCount + 1,
    updatedAt: now
  };
}

export function escrowAuctionItem(auction, sellerPortfolio) {
  if (!auction || auction.status !== "open" || auction.itemEscrowed === true) {
    throw new Error("Leilão inválido para reserva.");
  }
  const sellerAfter = applyAssetLines(
    sellerPortfolio,
    [{ itemId: auction.itemId, name: auction.itemName, quantity: auction.quantity }],
    {},
    "debit"
  );
  return {
    auction: { ...auction, itemEscrowed: true },
    sellerPortfolio: sellerAfter
  };
}

export function placeAuctionBidWithEscrow(
  auction,
  bidderId,
  bidAmount,
  bidderPortfolioInput,
  previousBidderPortfolioInput = null,
  now = Date.now()
) {
  const bidderPortfolio = normalizePortfolio(bidderPortfolioInput);
  const previousBidderId = auction?.highestBidderId || null;
  const previousPortfolio = previousBidderPortfolioInput
    ? normalizePortfolio(previousBidderPortfolioInput)
    : null;
  let previousFinal = previousPortfolio;
  if (previousBidderId) {
    if (!previousFinal) throw new Error("Carteira do maior lance atual não encontrada.");
    const existingReserve = previousFinal.auctionEscrow[auction.id];
    if (!existingReserve || existingReserve.amount !== auction.highestBid) {
      throw new Error("Reserva do maior lance atual está inconsistente.");
    }
    delete previousFinal.auctionEscrow[auction.id];
  }
  const sameBidder = previousBidderId === bidderId;
  const bidderBase = sameBidder ? previousFinal : bidderPortfolio;
  if (!bidderBase) throw new Error("Carteira do licitante não encontrada.");
  const updatedAuction = placeAuctionBid(auction, bidderId, bidAmount, now);
  const alreadyReserved = reservedCurrencyTotals(bidderBase.auctionEscrow)[auction.currency] || 0;
  const available = (bidderBase.balances[auction.currency] || 0) - alreadyReserved;
  if (available < updatedAuction.highestBid) {
    throw new Error(`Saldo disponível insuficiente. Lance necessário: ${updatedAuction.highestBid}.`);
  }
  bidderBase.auctionEscrow[auction.id] = {
    currency: auction.currency,
    amount: updatedAuction.highestBid
  };
  return {
    auction: updatedAuction,
    bidderPortfolio: bidderBase,
    previousBidderPortfolio: sameBidder ? bidderBase : previousFinal
  };
}

export function settleAuctionWithEscrow(
  auction,
  sellerPortfolioInput,
  winnerPortfolioInput = null,
  now = Date.now()
) {
  if (auction?.itemEscrowed !== true) throw new Error("O item do leilão não está reservado.");
  const settled = settleAuction(auction, now);
  const sellerPortfolio = normalizePortfolio(sellerPortfolioInput);
  if (settled.status === "unsold") {
    const returned = applyAssetLines(
      sellerPortfolio,
      [],
      {},
      "credit"
    );
    const sellerItems = new Map(returned.items.map(item => [item.itemId, item]));
    const existing = sellerItems.get(auction.itemId);
    sellerItems.set(auction.itemId, {
      itemId: auction.itemId,
      name: auction.itemName || existing?.name || auction.itemId,
      quantity: (existing?.quantity || 0) + auction.quantity
    });
    return {
      auction: settled,
      sellerPortfolio: { ...returned, items: [...sellerItems.values()] },
      winnerPortfolio: null
    };
  }

  if (!winnerPortfolioInput) throw new Error("Carteira do vencedor não encontrada.");
  const winnerPortfolio = normalizePortfolio(winnerPortfolioInput);
  const reserve = winnerPortfolio.auctionEscrow[auction.id];
  if (!reserve || reserve.currency !== auction.currency ||
      reserve.amount !== settled.finalPrice) {
    throw new Error("A reserva do lance vencedor está inconsistente.");
  }
  const winnerBalances = { ...winnerPortfolio.balances };
  winnerBalances[auction.currency] -= reserve.amount;
  delete winnerPortfolio.auctionEscrow[auction.id];
  const winnerAfterDebit = { ...winnerPortfolio, balances: winnerBalances };
  const sellerBalances = { ...sellerPortfolio.balances };
  sellerBalances[auction.currency] = (sellerBalances[auction.currency] || 0) + reserve.amount;
  if (!Number.isSafeInteger(sellerBalances[auction.currency])) {
    throw new RangeError("Saldo do vendedor excede o limite seguro.");
  }
  const winnerItems = new Map(winnerAfterDebit.items.map(item => [item.itemId, item]));
  const existing = winnerItems.get(auction.itemId);
  winnerItems.set(auction.itemId, {
    itemId: auction.itemId,
    name: auction.itemName || existing?.name || auction.itemId,
    quantity: (existing?.quantity || 0) + auction.quantity
  });
  return {
    auction: settled,
    sellerPortfolio: { ...sellerPortfolio, balances: sellerBalances },
    winnerPortfolio: { ...winnerAfterDebit, items: [...winnerItems.values()] }
  };
}

export function settleAuction(auction, now = Date.now()) {
  if (!auction || auction.status !== "open") throw new Error("Leilão já foi encerrado.");
  if (now < auction.endsAt) throw new Error("O leilão ainda está em andamento.");
  return {
    ...auction,
    status: auction.highestBidderId ? "sold" : "unsold",
    settledAt: now,
    winnerId: auction.highestBidderId,
    finalPrice: auction.highestBidderId ? auction.highestBid : 0,
    updatedAt: now
  };
}
