const mongoose = require('mongoose');

async function ping() {
  if (mongoose.connection.readyState !== 1) throw new Error('Database unavailable');
  await mongoose.connection.db.command({ ping: 1 });
}

async function connect(uri) {
  if (!uri) throw new Error('MONGO_URI is required');
  await mongoose.connect(uri, {
    bufferCommands: false,
    autoIndex: false,
    maxPoolSize: 10,
    minPoolSize: 0,
    serverSelectionTimeoutMS: 5000,
    waitQueueTimeoutMS: 5000,
    socketTimeoutMS: 10000,
  });
  await ping();
}

module.exports = { connect, ping };
