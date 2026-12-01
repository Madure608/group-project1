const mongoose = require('mongoose')

const adminRegistrationSchema = new mongoose.Schema({
  _id: {
    type: String,
    required: true
  },
  claimToken: {
    type: String,
    required: true
  },
  claimedAt: {
    type: Date,
    required: true
  }
}, { versionKey: false })

module.exports = mongoose.model('AdminRegistration', adminRegistrationSchema)
