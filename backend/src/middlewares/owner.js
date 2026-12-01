const { isObjectIdOrHexString } = require('mongoose');

function requireOwnedRecord(model) {
  return async (req, res, next) => {
    try {
      const id = req.params.id;
      const record = isObjectIdOrHexString(id)
        ? await model.findOne({ _id: id, ownerId: req.identity.sub })
        : null;
      if (!record) return res.status(404).json({ error: { message: 'Resource unavailable' } });
      req.ownedRecord = record;
      next();
    } catch (error) {
      next(error);
    }
  };
}

module.exports = requireOwnedRecord;
