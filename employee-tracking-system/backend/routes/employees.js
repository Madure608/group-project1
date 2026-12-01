const express = require('express')
const User = require('../models/User')
const authenticate = require('../middleware/authenticate')

const router = express.Router()

router.get('/active', authenticate, async (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ message: 'Administrator access is required' })
  }

  try {
    const employees = await User.find({
      role: 'employee',
      isActive: true
    }).select('name email').sort({ name: 1 }).lean()

    return res.json({ employees })
  } catch (error) {
    console.error('Active employee lookup failed:', error)
    return res.status(500).json({ message: 'Unable to retrieve active employees' })
  }
})

module.exports = router
