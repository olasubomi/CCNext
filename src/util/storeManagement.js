export function storeRequestMessage(error, fallback) {
  const message = error.response?.data?.message;
  const detail = typeof message === "string" ? message : message?.message;
  return typeof detail === "string" && detail ? detail : fallback;
}
