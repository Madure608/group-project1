const express = require('express')
const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
const { randomUUID } = require('crypto')
const AdminRegistration = require('../models/AdminRegistration')
const User = require('../models/User')
const authenticate = require('../middleware/authenticate')

const router = express.Router()
const ADMIN_REGISTRATION_ID = 'initial-admin'

const createToken = user => jwt.sign(
  { userId: user._id.toString(), role: user.role },
  process.env.JWT_SECRET,
  { expiresIn: process.env.JWT_EXPIRES_IN || '1d' }
)

router.get('/register-admin/status', async (req, res) => {
  try {
    const [existingAdmin, registrationClaim] = await Promise.all([
      User.exists({ role: 'admin' }),
      AdminRegistration.exists({ _id: ADMIN_REGISTRATION_ID })
    ])

    return res.json({ available: !existingAdmin && !registrationClaim })
  } catch (error) {
    console.error('Admin registration status check failed:', error)
    return res.status(500).json({ message: 'Unable to check admin registration status' })
  }
})

router.post('/register-admin', async (req, res) => {
  const { name, email, password } = req.body || {}

  if (
    typeof name !== 'string' ||
    !name.trim() ||
    typeof email !== 'string' ||
    !email.trim() ||
    typeof password !== 'string' ||
    password.length < 8
  ) {
    return res.status(400).json({ message: 'Valid name, email, and password are required' })
  }

  const claimToken = randomUUID()
  const normalizedEmail = email.trim().toLowerCase()
  let claimAcquired = false
  let registrationComplete = false

  try {
    if (await User.exists({ role: 'admin' })) {
      return res.status(403).json({ message: 'Admin registration is closed' })
    }

    let claim

    try {
      claim = await AdminRegistration.findOneAndUpdate(
        { _id: ADMIN_REGISTRATION_ID, claimToken: { $exists: false } },
        { $set: { claimToken, claimedAt: new Date() } },
        { new: true, upsert: true }
      )
    } catch (error) {
      if (error.code === 11000) {
        return res.status(403).json({ message: 'Admin registration is closed' })
      }

      throw error
    }

    if (!claim || claim.claimToken !== claimToken) {
      return res.status(403).json({ message: 'Admin registration is closed' })
    }

    claimAcquired = true

    if (await User.exists({ role: 'admin' })) {
      return res.status(403).json({ message: 'Admin registration is closed' })
    }

    if (await User.exists({ email: normalizedEmail })) {
      return res.status(409).json({ message: 'An account with this email already exists' })
    }

    const hashedPassword = await bcrypt.hash(password, 12)
    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password: hashedPassword,
      role: 'admin'
    })
    registrationComplete = true

    return res.status(201).json({
      token: createToken(user),
      role: user.role,
      userId: user._id.toString(),
      name: user.name
    })
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'An account with this email already exists' })
    }

    console.error('Admin registration failed:', error)
    return res.status(500).json({ message: 'Unable to register admin account' })
  } finally {
    if (claimAcquired && !registrationComplete) {
      try {
        await AdminRegistration.deleteOne({
          _id: ADMIN_REGISTRATION_ID,
          claimToken
        })
      } catch (error) {
        console.error('Failed to release admin registration claim:', error)
      }
    }
  }
})

router.post('/admins', authenticate, async (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ message: 'Administrator access is required' })
  }

  const { name, email, password } = req.body || {}

  if (
    typeof name !== 'string' ||
    !name.trim() ||
    typeof email !== 'string' ||
    !email.trim() ||
    typeof password !== 'string' ||
    password.length < 8
  ) {
    return res.status(400).json({ message: 'Valid name, email, and password are required' })
  }

  try {
    const normalizedEmail = email.trim().toLowerCase()

    if (await User.exists({ email: normalizedEmail })) {
      return res.status(409).json({ message: 'An account with this email already exists' })
    }

    const hashedPassword = await bcrypt.hash(password, 12)
    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password: hashedPassword,
      role: 'admin'
    })

    return res.status(201).json({
      message: 'Admin account created',
      name: user.name,
      email: user.email
    })
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'An account with this email already exists' })
    }

    console.error('Admin account creation failed:', error)
    return res.status(500).json({ message: 'Unable to create admin account' })
  }
})

router.post('/register', async (req, res) => {
  const { name, email, password, role } = req.body

  if (
    typeof name !== 'string' ||
    !name.trim() ||
    typeof email !== 'string' ||
    !email.trim() ||
    typeof password !== 'string' ||
    password.length < 8
  ) {
    return res.status(400).json({ message: 'Valid name, email, and password are required' })
  }

  if (role === 'admin') {
    return res.status(403).json({ message: 'Admin accounts cannot be registered publicly' })
  }

  if (role !== undefined && role !== 'employee') {
    return res.status(400).json({ message: 'Role must be employee' })
  }

  try {
    const normalizedEmail = email.trim().toLowerCase()
    const existingUser = await User.findOne({ email: normalizedEmail })

    if (existingUser) {
      return res.status(409).json({ message: 'An account with this email already exists' })
    }

    const hashedPassword = await bcrypt.hash(password, 12)
    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password: hashedPassword,
      role: role || 'employee'
    })

    return res.status(201).json({
      token: createToken(user),
      role: user.role,
      userId: user._id.toString(),
      name: user.name
    })
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'An account with this email already exists' })
    }

    console.error('Registration failed:', error)
    return res.status(500).json({ message: 'Unable to register account' })
  }
})

router.post('/login', async (req, res) => {
  const { email, password } = req.body

  if (typeof email !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ message: 'Email and password are required' })
  }

  try {
    const user = await User.findOne({ email: email.trim().toLowerCase() }).select('+password')

    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ message: 'Invalid email or password' })
    }

    return res.json({
      token: createToken(user),
      role: user.role,
      userId: user._id.toString(),
      name: user.name
    })
  } catch (error) {
    console.error('Login failed:', error)
    return res.status(500).json({ message: 'Unable to log in' })
  }
})

module.exports = router
