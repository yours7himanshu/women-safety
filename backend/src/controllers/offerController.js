const Joi = require('joi');
const Offer = require('../models/offer');

const schema = Joi.object({ email: Joi.string().trim().lowercase().max(254).email({ tlds: false }).required() });

module.exports = async (req, res, next) => {
  const { error, value } = schema.validate(req.body);
  if (error || !value) return res.status(422).json({ message: 'Enter a valid email address.' });
  try {
    await Offer.create(value);
    res.status(201).json({ message: 'Subscription received.' });
  } catch (error) {
    next(error);
  }
};
