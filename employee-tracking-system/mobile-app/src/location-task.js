import AsyncStorage from '@react-native-async-storage/async-storage'
import Constants from 'expo-constants'
import * as Location from 'expo-location'
import * as TaskManager from 'expo-task-manager'
import { io } from 'socket.io-client'
import { AppState, Platform } from 'react-native'

export const API_URL = (
  Constants.expoConfig?.extra?.apiBaseUrl ||
  process.env.EXPO_PUBLIC_API_URL ||
  'https://group-project1-employee-tracking-sy.vercel.app'
).replace(/\/+$/, '')
export const LOCATION_TASK_NAME = 'employee-location-background-task'
export const LOCATION_OPTIONS = {
  accuracy: Location.Accuracy.High,
  timeInterval: 5000,
  distanceInterval: 5
}
export const BACKGROUND_LOCATION_OPTIONS = {
  ...LOCATION_OPTIONS,
  showsBackgroundLocationIndicator: true,
  foregroundService: {
    notificationTitle: 'Shift tracking active',
    notificationBody: 'Your location is shared while your shift is active.',
    notificationColor: '#2459D3'
  }
}

const TOKEN_KEY = 'authToken'
const USER_ID_KEY = 'userId'
const NAME_KEY = 'employeeName'
const SHIFT_ACTIVE_KEY = 'shiftActive'
const SOCKET_PATH = '/api/socket-io/socket.io'

let trackingSocket = null
let trackingSocketToken = null

export const connectTrackingSocket = async session => {
  if (trackingSocket && trackingSocketToken !== session.token) {
    trackingSocket.disconnect()
    trackingSocket = null
  }

  if (!trackingSocket) {
    trackingSocket = io(API_URL, {
      auth: { token: session.token },
      autoConnect: false,
      reconnection: true,
      path: SOCKET_PATH,
      transports: ['websocket']
    })
    trackingSocketToken = session.token
  }

  if (trackingSocket.connected) {
    return trackingSocket
  }

  const socket = trackingSocket

  return new Promise((resolve, reject) => {
    let timeout

    const cleanup = () => {
      clearTimeout(timeout)
      socket.off('connect', onConnect)
      socket.off('connect_error', onError)
    }

    const onConnect = () => {
      cleanup()
      resolve(socket)
    }

    const onError = error => {
      cleanup()
      reject(error)
    }

    socket.on('connect', onConnect)
    socket.on('connect_error', onError)
    timeout = setTimeout(() => {
      cleanup()
      reject(new Error('Could not connect to the location server'))
    }, 12000)
    socket.connect()
  })
}

export const disconnectTrackingSocket = () => {
  if (trackingSocket) {
    trackingSocket.disconnect()
    trackingSocket = null
    trackingSocketToken = null
  }
}

export const emitLocation = (session, coords) => {
  if (!trackingSocket?.connected) {
    return
  }

  trackingSocket.emit('send-location', {
    userId: session.userId,
    name: session.name,
    latitude: coords.latitude,
    longitude: coords.longitude
  })
}

if (Platform.OS !== 'web' && !TaskManager.isTaskDefined(LOCATION_TASK_NAME)) {
  TaskManager.defineTask(LOCATION_TASK_NAME, async ({ data, error }) => {
    if (error) {
      console.error('Background location task failed:', error)
      return
    }

    if (Platform.OS === 'web' || AppState.currentState === 'active') {
      return
    }

    try {
      const storedValues = Object.fromEntries(await AsyncStorage.multiGet([
        TOKEN_KEY,
        USER_ID_KEY,
        NAME_KEY,
        SHIFT_ACTIVE_KEY
      ]))

      if (
        storedValues[SHIFT_ACTIVE_KEY] !== 'true' ||
        !storedValues[TOKEN_KEY] ||
        !storedValues[USER_ID_KEY]
      ) {
        return
      }

      const locations = data?.locations || []

      if (locations.length === 0) {
        return
      }

      const session = {
        token: storedValues[TOKEN_KEY],
        userId: storedValues[USER_ID_KEY],
        name: storedValues[NAME_KEY] || 'Employee'
      }

      await connectTrackingSocket(session)

      for (const location of locations) {
        emitLocation(session, location.coords)
      }
    } catch (taskError) {
      console.error('Unable to send background location:', taskError)
    }
  })
}
