export function roundMoney(value) {
  return Number(value.toFixed(2));
}

export function formatMoney(value, currency = "USD") {
  return `${roundMoney(value).toFixed(2)} ${currency}`;
}
