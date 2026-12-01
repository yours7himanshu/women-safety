const Joi = require('joi');

const email = Joi.string().trim().lowercase().email({ tlds: { allow: false } }).max(254).required();
const deviceLabel = Joi.string().trim().min(1).max(80).default('Web browser');
const loginPassword = Joi.string().max(72, 'utf8').required();

exports.authSchemaRegister = Joi.object({
  name: Joi.string().trim().min(1).max(100).required(),
  username: Joi.string().trim().min(3).max(60).required(),
  email,
  password: loginPassword.min(10),
});

exports.authSchemaLogin = Joi.object({ email, password: loginPassword, deviceLabel });
