const { ZodError } = require('zod');
const { BadRequestError } = require('../utils/errors');

function validate(schema, source = 'body') {
  return (req, _res, next) => {
    try {
      const parsed = schema.parse(req[source]);
      req[source] = parsed;
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        const details = err.errors.map((e) => `${e.path.join('.')}: ${e.message}`);
        return next(new BadRequestError(details[0] || 'Validation error', details));
      }
      return next(err);
    }
  };
}

module.exports = { validate };
