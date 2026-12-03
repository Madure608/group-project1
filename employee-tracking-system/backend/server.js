require('dotenv').config()

const http = require('http')
const path = require('path')
const express = require('express')
const cors = require('cors')
const mongoose = require('mongoose')
const { Server } = require('socket.io')
const jwt = require('jsonwebtoken')
const User = require('./models/User')
const Location = require('./models/Location')
const authRoutes = require('./routes/auth')
const locationRoutes = require('./routes/locations')
const employeeRoutes = require('./routes/employees')

const app = express()
const server = http.createServer(app)
const allowedOrigin = process.env.CLIENT_ORIGIN || '*'
const io = new Server(server, {
  path: '/api/socket-io/socket.io',
  cors: {
    origin: allowedOrigin,
    methods: ['GET', 'POST']
  }
})
const socketUsers = new Map()
const userSocketCounts = new Map()

let isConnected = false

const connectDB = async () => {
  if (isConnected) return
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required')
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is required')
  await mongoose.connect(process.env.MONGO_URI)
  isConnected = true
}

app.use(cors({ origin: allowedOrigin }))
app.use(express.json())

app.use(async (req, res, next) => {
  try {
    await connectDB()
    next()
  } catch (error) {
    console.error('Database connection failed:', error)
    res.status(500).json({ message: 'Database connection error' })
  }
})

app.use('/api/auth', authRoutes)
app.use('/api/locations', locationRoutes)
app.use('/api/employees', employeeRoutes)
app.get('/config.js', (req, res) => {
  res.set('Cache-Control', 'no-store')
  res.type('application/javascript').send(
    `window.APP_CONFIG = Object.freeze(${JSON.stringify({
      API_BASE_URL: process.env.API_BASE_URL || ''
    })})`
  )
})
app.use(express.static(path.resolve(__dirname, '../admin-web')))

io.use(async (socket, next) => {
  const token = socket.handshake.auth && socket.handshake.auth.token

  if (typeof token !== 'string') {
    return next(new Error('Authentication token is required'))
  }

  let identity

  try {
    identity = jwt.verify(token, process.env.JWT_SECRET)

    if (
      typeof identity.userId !== 'string' ||
      !['admin', 'employee'].includes(identity.role)
    ) {
      return next(new Error('Invalid authentication token'))
    }
  } catch (error) {
    return next(new Error('Invalid authentication token'))
  }

  try {
    await connectDB()
    const user = await User.findById(identity.userId).select('name role')

    if (!user || user.role !== identity.role) {
      return next(new Error('Invalid authentication token'))
    }

    socket.data.user = {
      userId: user._id.toString(),
      name: user.name,
      role: user.role
    }
    return next()
  } catch (error) {
    console.error('Socket authentication failed:', error)
    return next(new Error('Unable to authenticate socket'))
  }
})

io.on('connection', socket => {
  const { userId, name, role } = socket.data.user
  const connectionCount = (userSocketCounts.get(userId) || 0) + 1

  socketUsers.set(socket.id, userId)
  userSocketCounts.set(userId, connectionCount)

  User.updateOne({ _id: userId }, { isActive: true }).then(() => {
    if (userSocketCounts.get(userId) > 0 && role === 'employee') {
      io.emit('employee-status', { userId, name, isActive: true })
    }
  }).catch(error => {
    console.error('Failed to update user status after connection:', error)
  })

  socket.on('send-location', async data => {
    if (
      !data ||
      typeof data.userId !== 'string' ||
      !/^[a-f\d]{24}$/i.test(data.userId) ||
      typeof data.name !== 'string' ||
      !Number.isFinite(data.latitude) ||
      data.latitude < -90 ||
      data.latitude > 90 ||
      !Number.isFinite(data.longitude) ||
      data.longitude < -180 ||
      data.longitude > 180
    ) {
      socket.emit('location-error', { message: 'Invalid location data' })
      return
    }

    if (userId.toLowerCase() !== data.userId.toLowerCase()) {
      socket.emit('location-error', { message: 'You cannot submit locations for another user' })
      return
    }

    try {
      const location = await Location.create({
        userId,
        latitude: data.latitude,
        longitude: data.longitude
      })

      io.emit('receive-location', {
        userId,
        name,
        latitude: location.latitude,
        longitude: location.longitude,
        timestamp: location.timestamp
      })
    } catch (error) {
      console.error('Failed to save location:', error)
      socket.emit('location-error', { message: 'Unable to record location' })
    }
  })

  socket.on('disconnect', async () => {
    const userId = socketUsers.get(socket.id)

    if (!userId) {
      return
    }

    socketUsers.delete(socket.id)
    const remainingSockets = (userSocketCounts.get(userId) || 1) - 1

    try {
      if (remainingSockets === 0) {
        userSocketCounts.delete(userId)
        await User.updateOne({ _id: userId }, { isActive: false })
        if (role === 'employee') {
          io.emit('employee-status', { userId, isActive: false })
        }
      } else {
        userSocketCounts.set(userId, remainingSockets)
      }
    } catch (error) {
      console.error('Failed to update user status after disconnect:', error)
    }
  })
})

const start = async () => {
  await connectDB()

  const port = Number(process.env.PORT) || 5000
  server.listen(port, () => {
    console.log(`Server listening on port ${port}`)
  })
}

if (require.main === module) {
  start().catch(error => {
    console.error('Server startup failed:', error)
    process.exitCode = 1
  })
}

module.exports = server