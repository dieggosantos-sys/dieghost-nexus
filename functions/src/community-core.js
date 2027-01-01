const MAX_COMMENT_LENGTH = 500;

function validId(value) {
  return typeof value === "string" && value.trim().length > 0 &&
    value.trim().length <= 128 && !/[/.#?\[\]]/.test(value.trim());
}

export function validateCommunityRatingInput({ userId, templateId, stars, comment = "" }) {
  if (!validId(userId) || !validId(templateId)) {
    throw new TypeError("Identificadores inválidos.");
  }
  const value = Number(stars);
  if (!Number.isInteger(value) || value < 1 || value > 5) {
    throw new TypeError("A avaliação deve ser de 1 a 5 estrelas.");
  }
  if (typeof comment !== "string" || comment.trim().length > MAX_COMMENT_LENGTH) {
    throw new TypeError("O comentário ultrapassa 500 caracteres.");
  }
  return { userId, templateId, stars: value, comment: comment.trim() };
}

export function calculateRatingAggregate({
  currentAverage = 0,
  currentCount = 0,
  previousStars = null,
  nextStars
}) {
  const average = Number(currentAverage);
  const count = Number(currentCount);
  if (!Number.isFinite(average) || average < 0 || average > 5 ||
      !Number.isInteger(count) || count < 0) {
    throw new TypeError("Agregado de avaliações inválido.");
  }
  if (!Number.isInteger(nextStars) || nextStars < 1 || nextStars > 5) {
    throw new TypeError("Nova avaliação inválida.");
  }
  const oldStars = previousStars === null ? null : Number(previousStars);
  if (oldStars !== null && (!Number.isInteger(oldStars) || oldStars < 1 || oldStars > 5)) {
    throw new TypeError("Avaliação anterior inválida.");
  }
  const nextCount = count + (oldStars === null ? 1 : 0);
  const total = average * count - (oldStars ?? 0) + nextStars;
  return {
    ratingCount: nextCount,
    ratingAverage: nextCount ? Math.round((total / nextCount) * 100) / 100 : 0
  };
}
