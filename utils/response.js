function success(res, message, data, statusCode = 200, pagination = null) {
  const body = { message, data };
  if (pagination) body.pagination = pagination;
  return res.status(statusCode).json(body);
}

function error(res, message, statusCode = 500) {
  return res.status(statusCode).json({ message, data: null });
}

module.exports = { success, error };
