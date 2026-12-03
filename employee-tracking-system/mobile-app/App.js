import AsyncStorage from '@react-native-async-storage/async-storage'
import * as Location from 'expo-location'
import * as TaskManager from 'expo-task-manager'
import { useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import {
  API_URL,
  BACKGROUND_LOCATION_OPTIONS,
  LOCATION_OPTIONS,
  LOCATION_TASK_NAME,
  connectTrackingSocket,
  disconnectTrackingSocket,
  emitLocation
} from './src/location-task'

const TOKEN_KEY = 'authToken'
const USER_ID_KEY = 'userId'
const NAME_KEY = 'employeeName'
const SHIFT_ACTIVE_KEY = 'shiftActive'

const formatCoordinate = value => (
  typeof value === 'number' ? value.toFixed(6) : 'Waiting for GPS'
)

export default function App() {
  const [appReady, setAppReady] = useState(false)
  const [employee, setEmployee] = useState(null)
  const [isRegistering, setIsRegistering] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [currentLocation, setCurrentLocation] = useState(null)
  const [isTracking, setIsTracking] = useState(false)
  const [isBackgroundTracking, setIsBackgroundTracking] = useState(false)
  const [isBusy, setIsBusy] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const watcherRef = useRef(null)
  const watcherStartingRef = useRef(false)
  const trackingActiveRef = useRef(false)
  const backgroundTrackingRef = useRef(false)

  useEffect(() => {
    let mounted = true

    const restoreSession = async () => {
      try {
        const values = Object.fromEntries(await AsyncStorage.multiGet([
          TOKEN_KEY,
          USER_ID_KEY,
          NAME_KEY,
          SHIFT_ACTIVE_KEY
        ]))

        if (values[TOKEN_KEY] && values[USER_ID_KEY]) {
          setEmployee({
            token: values[TOKEN_KEY],
            userId: values[USER_ID_KEY],
            name: values[NAME_KEY] || 'Employee'
          })

          if (
            values[SHIFT_ACTIVE_KEY] === 'true' &&
            Platform.OS !== 'web' &&
            await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK_NAME)
          ) {
            trackingActiveRef.current = true
            backgroundTrackingRef.current = true
            setIsTracking(true)
            setIsBackgroundTracking(true)
          } else if (values[SHIFT_ACTIVE_KEY] === 'true') {
            await AsyncStorage.setItem(SHIFT_ACTIVE_KEY, 'false')
          }
        }
      } catch {
        setErrorMessage('Unable to restore the saved login. Please sign in again.')
      } finally {
        if (mounted) {
          setAppReady(true)
        }
      }
    }

    restoreSession()

    return () => {
      mounted = false
    }
  }, [])

  useEffect(() => {
    if (!employee || !isTracking) {
      return undefined
    }

    let active = true

    const startForegroundWatcher = async () => {
      if (
        !active ||
        !trackingActiveRef.current ||
        watcherRef.current ||
        watcherStartingRef.current ||
        AppState.currentState !== 'active'
      ) {
        return
      }

      watcherStartingRef.current = true

      try {
        await connectTrackingSocket(employee)
        const watcher = await Location.watchPositionAsync(
          LOCATION_OPTIONS,
          location => {
            if (!trackingActiveRef.current) {
              return
            }

            const coords = {
              latitude: location.coords.latitude,
              longitude: location.coords.longitude
            }
            setCurrentLocation(coords)
            emitLocation(employee, coords)
          },
          reason => setErrorMessage(`Location update failed: ${reason}`)
        )

        if (
          active &&
          trackingActiveRef.current &&
          AppState.currentState === 'active'
        ) {
          watcherRef.current = watcher
        } else {
          watcher.remove()
        }
      } catch (error) {
        setErrorMessage(error.message || 'Unable to start foreground location updates')
      } finally {
        watcherStartingRef.current = false
      }
    }

    startForegroundWatcher()

    const appStateSubscription = AppState.addEventListener('change', nextState => {
      if (nextState === 'active') {
        startForegroundWatcher()
      } else if (backgroundTrackingRef.current) {
        watcherRef.current?.remove()
        watcherRef.current = null
      }
    })

    return () => {
      active = false
      appStateSubscription.remove()
      watcherRef.current?.remove()
      watcherRef.current = null
    }
  }, [employee, isTracking])

  const handleLogin = async () => {
    if (!email.trim() || !password) {
      setErrorMessage('Enter your email address and password.')
      return
    }

    setIsBusy(true)
    setErrorMessage('')

    try {
      const response = await fetch(`${API_URL}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          email: email.trim(),
          password
        })
      })
      const result = await response.json().catch(() => ({}))

      if (!response.ok) {
        throw new Error(result.message || 'Unable to sign in. Check your credentials.')
      }

      if (result.role !== 'employee') {
        throw new Error('This account does not have employee access.')
      }

      if (!result.token || !result.userId) {
        throw new Error('The server did not return a valid employee session.')
      }

      const session = {
        token: result.token,
        userId: result.userId,
        name: result.name || 'Employee'
      }

      await AsyncStorage.multiSet([
        [TOKEN_KEY, session.token],
        [USER_ID_KEY, session.userId],
        [NAME_KEY, session.name],
        [SHIFT_ACTIVE_KEY, 'false']
      ])
      setEmployee(session)
      setPassword('')
    } catch (error) {
      setErrorMessage(error.message || 'Unable to sign in. Please try again.')
    } finally {
      setIsBusy(false)
    }
  }

  const handleRegister = async () => {
    if (!name.trim() || !email.trim() || !password) {
      setErrorMessage('Enter your name, email address, and password.')
      return
    }

    if (password.length < 8) {
      setErrorMessage('Password must be at least 8 characters long.')
      return
    }

    setIsBusy(true)
    setErrorMessage('')

    try {
      const response = await fetch(`${API_URL}/api/auth/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          password,
          role: 'employee'
        })
      })
      const result = await response.json().catch(() => ({}))

      if (!response.ok) {
        throw new Error(result.message || 'Unable to create your account.')
      }

      if (result.role !== 'employee') {
        throw new Error('This account does not have employee access.')
      }

      if (!result.token || !result.userId) {
        throw new Error('The server did not return a valid employee session.')
      }

      const session = {
        token: result.token,
        userId: result.userId,
        name: result.name || name.trim()
      }

      await AsyncStorage.multiSet([
        [TOKEN_KEY, session.token],
        [USER_ID_KEY, session.userId],
        [NAME_KEY, session.name],
        [SHIFT_ACTIVE_KEY, 'false']
      ])
      setEmployee(session)
      setName('')
      setPassword('')
    } catch (error) {
      setErrorMessage(error.message || 'Unable to create your account. Please try again.')
    } finally {
      setIsBusy(false)
    }
  }

  const handleStartShift = async () => {
    if (Platform.OS === 'web') {
      setErrorMessage('GPS shift tracking is available in the iOS and Android apps.')
      return
    }

    setIsBusy(true)
    setErrorMessage('')

    try {
      const foregroundPermission = await Location.requestForegroundPermissionsAsync()

      if (!foregroundPermission.granted) {
        throw new Error('Foreground location permission is required to start a shift.')
      }

      const backgroundPermission = await Location.requestBackgroundPermissionsAsync()
      const backgroundTrackingAvailable = backgroundPermission.granted &&
        await TaskManager.isAvailableAsync()

      await connectTrackingSocket(employee)

      const initialLocation = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High
      })
      const coords = {
        latitude: initialLocation.coords.latitude,
        longitude: initialLocation.coords.longitude
      }

      await AsyncStorage.setItem(SHIFT_ACTIVE_KEY, 'true')

      let backgroundWarning = ''

      if (backgroundTrackingAvailable) {
        try {
          if (!(await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK_NAME))) {
            await Location.startLocationUpdatesAsync(
              LOCATION_TASK_NAME,
              BACKGROUND_LOCATION_OPTIONS
            )
          }
        } catch (backgroundError) {
          backgroundWarning = 'Background tracking is unavailable in this build. Tracking will continue while the app is open.'
          console.error('Unable to start background location service:', backgroundError)
        }
      } else {
        backgroundWarning = backgroundPermission.granted
          ? 'Background tracking requires an Expo development build. Tracking will continue while the app is open.'
          : 'Background permission was not granted. Tracking will continue while the app is open.'
      }

      trackingActiveRef.current = true
      backgroundTrackingRef.current = backgroundTrackingAvailable &&
        await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK_NAME).catch(() => false)
      setCurrentLocation(coords)
      emitLocation(employee, coords)
      setIsTracking(true)
      setIsBackgroundTracking(backgroundTrackingRef.current)
      setErrorMessage(backgroundWarning)
    } catch (error) {
      trackingActiveRef.current = false
      backgroundTrackingRef.current = false
      await AsyncStorage.setItem(SHIFT_ACTIVE_KEY, 'false').catch(storageError => {
        console.error('Unable to clear shift status:', storageError)
      })

      if (
        Platform.OS !== 'web' &&
        await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK_NAME).catch(() => false)
      ) {
        await Location.stopLocationUpdatesAsync(LOCATION_TASK_NAME).catch(stopError => {
          console.error('Unable to stop background location updates:', stopError)
        })
      }

      disconnectTrackingSocket()
      setErrorMessage(error.message || 'Unable to start location tracking.')
    } finally {
      setIsBusy(false)
    }
  }

  const stopShiftResources = async () => {
    trackingActiveRef.current = false
    backgroundTrackingRef.current = false
    watcherRef.current?.remove()
    watcherRef.current = null

    let cleanupError = null

    try {
      await AsyncStorage.setItem(SHIFT_ACTIVE_KEY, 'false')
    } catch (error) {
      cleanupError = error
    }

    if (Platform.OS !== 'web') {
      try {
        if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK_NAME)) {
          await Location.stopLocationUpdatesAsync(LOCATION_TASK_NAME)
        }
      } catch (error) {
        cleanupError = cleanupError || error
      }
    }

    disconnectTrackingSocket()
    setIsTracking(false)
    setIsBackgroundTracking(false)

    if (cleanupError) {
      throw cleanupError
    }
  }

  const handleStopShift = async () => {
    setIsBusy(true)
    setErrorMessage('')

    try {
      await stopShiftResources()
    } catch (error) {
      setErrorMessage(error.message || 'Unable to stop location tracking cleanly.')
    } finally {
      setIsBusy(false)
    }
  }

  const handleLogout = async () => {
    setIsBusy(true)
    let logoutError = null

    try {
      await stopShiftResources()
    } catch (error) {
      logoutError = error
    }

    try {
      await AsyncStorage.multiRemove([
        TOKEN_KEY,
        USER_ID_KEY,
        NAME_KEY,
        SHIFT_ACTIVE_KEY
      ])
    } catch (error) {
      logoutError = logoutError || error
    }

    disconnectTrackingSocket()
    setEmployee(null)
    setIsTracking(false)
    setIsBackgroundTracking(false)
    setCurrentLocation(null)
    setErrorMessage(logoutError?.message || '')
    setIsBusy(false)
  }

  if (!appReady) {
    return (
      <SafeAreaView style={styles.loadingScreen}>
        <ActivityIndicator size="large" color="#2459D3" />
      </SafeAreaView>
    )
  }

  if (!employee) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar barStyle="dark-content" />
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            contentContainerStyle={styles.loginContent}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.brandMark}>
              <Text style={styles.brandMarkText}>ET</Text>
            </View>
            <Text style={styles.eyebrow}>EMPLOYEE TRACKER</Text>
            <Text style={styles.loginTitle}>
              {isRegistering ? 'Create account' : 'Welcome back'}
            </Text>
            <Text style={styles.subtitle}>
              {isRegistering
                ? 'Register as an employee to start using the app.'
                : 'Sign in to start your shift and share your location.'}
            </Text>

            <View style={styles.form}>
              {isRegistering ? (
                <>
                  <Text style={styles.label}>Name</Text>
                  <TextInput
                    autoCapitalize="words"
                    autoComplete="name"
                    onChangeText={setName}
                    placeholder="Your name"
                    placeholderTextColor="#8A94A6"
                    style={styles.input}
                    value={name}
                  />
                </>
              ) : null}
              <Text style={styles.label}>Email address</Text>
              <TextInput
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                onChangeText={setEmail}
                placeholder="name@company.com"
                placeholderTextColor="#8A94A6"
                style={styles.input}
                value={email}
              />
              <Text style={styles.label}>Password</Text>
              <TextInput
                autoCapitalize="none"
                autoComplete={isRegistering ? 'new-password' : 'current-password'}
                onChangeText={setPassword}
                onSubmitEditing={isRegistering ? handleRegister : handleLogin}
                placeholder={isRegistering ? 'At least 8 characters' : 'Enter your password'}
                placeholderTextColor="#8A94A6"
                secureTextEntry
                style={styles.input}
                value={password}
              />
              {errorMessage ? <Text style={styles.error}>{errorMessage}</Text> : null}
              <Pressable
                accessibilityRole="button"
                disabled={isBusy}
                onPress={isRegistering ? handleRegister : handleLogin}
                style={({ pressed }) => [
                  styles.primaryButton,
                  (pressed || isBusy) && styles.buttonPressed
                ]}
              >
                {isBusy
                  ? <ActivityIndicator color="#FFFFFF" />
                  : <Text style={styles.primaryButtonText}>
                      {isRegistering ? 'Create account' : 'Sign in'}
                    </Text>}
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={isBusy}
                onPress={() => {
                  setIsRegistering(!isRegistering)
                  setErrorMessage('')
                }}
                style={styles.authToggle}
              >
                <Text style={styles.authToggleText}>
                  {isRegistering
                    ? 'Already have an account? Sign in'
                    : "Don't have an account? Register"}
                </Text>
              </Pressable>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" />
      <ScrollView
        contentContainerStyle={styles.trackingContent}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <View>
            <Text style={styles.eyebrow}>EMPLOYEE TRACKER</Text>
            <Text style={styles.trackingTitle}>Your shift</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            disabled={isBusy}
            onPress={handleLogout}
            style={styles.logoutButton}
          >
            <Text style={styles.logoutButtonText}>Log out</Text>
          </Pressable>
        </View>

        <View style={styles.welcomeCard}>
          <Text style={styles.cardLabel}>EMPLOYEE</Text>
          <Text style={styles.employeeName}>{employee.name}</Text>
          <View style={[styles.statusPill, isTracking ? styles.statusActive : styles.statusInactive]}>
            <View style={[styles.statusDot, isTracking ? styles.dotActive : styles.dotInactive]} />
            <Text style={[styles.statusText, isTracking ? styles.statusTextActive : styles.statusTextInactive]}>
              {isTracking ? 'Tracking Active' : 'Tracking Inactive'}
            </Text>
          </View>
        </View>

        <View style={styles.locationCard}>
          <View style={styles.locationHeading}>
            <View>
              <Text style={styles.cardLabel}>CURRENT LOCATION</Text>
              <Text style={styles.locationTitle}>GPS coordinates</Text>
            </View>
            {isTracking ? <ActivityIndicator color="#2459D3" /> : null}
          </View>
          <View style={styles.coordinateRow}>
            <Text style={styles.coordinateLabel}>Latitude</Text>
            <Text style={styles.coordinateValue}>
              {formatCoordinate(currentLocation?.latitude)}
            </Text>
          </View>
          <View style={styles.coordinateDivider} />
          <View style={styles.coordinateRow}>
            <Text style={styles.coordinateLabel}>Longitude</Text>
            <Text style={styles.coordinateValue}>
              {formatCoordinate(currentLocation?.longitude)}
            </Text>
          </View>
        </View>

        <Text style={styles.permissionNote}>
          {isBackgroundTracking
            ? 'Location is shared every 5 seconds during an active shift, including when the app is in the background.'
            : 'Location is shared during an active shift. Background tracking requires permission and a development build.'}
        </Text>

        {errorMessage ? <Text style={styles.error}>{errorMessage}</Text> : null}

        <Pressable
          accessibilityRole="button"
          disabled={isBusy}
          onPress={isTracking ? handleStopShift : handleStartShift}
          style={({ pressed }) => [
            styles.shiftButton,
            isTracking ? styles.stopButton : styles.startButton,
            (pressed || isBusy) && styles.buttonPressed
          ]}
        >
          {isBusy
            ? <ActivityIndicator color="#FFFFFF" />
            : <Text style={styles.primaryButtonText}>
                {isTracking ? 'Stop Shift' : 'Start Shift'}
              </Text>}
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  flex: {
    flex: 1
  },
  safeArea: {
    flex: 1,
    backgroundColor: '#F4F7FC'
  },
  loadingScreen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F4F7FC'
  },
  loginContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 26,
    paddingVertical: 36
  },
  brandMark: {
    width: 54,
    height: 54,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 28,
    borderRadius: 16,
    backgroundColor: '#2459D3'
  },
  brandMarkText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '800'
  },
  eyebrow: {
    color: '#2459D3',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.5
  },
  loginTitle: {
    marginTop: 10,
    color: '#17243A',
    fontSize: 31,
    fontWeight: '800'
  },
  subtitle: {
    marginTop: 8,
    color: '#6E7B90',
    fontSize: 15,
    lineHeight: 23
  },
  form: {
    marginTop: 34
  },
  label: {
    marginBottom: 8,
    color: '#25334A',
    fontSize: 14,
    fontWeight: '600'
  },
  input: {
    height: 54,
    marginBottom: 20,
    paddingHorizontal: 15,
    color: '#17243A',
    fontSize: 15,
    backgroundColor: '#FFFFFF',
    borderColor: '#DCE3ED',
    borderRadius: 12,
    borderWidth: 1
  },
  primaryButton: {
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
    paddingHorizontal: 18,
    borderRadius: 12,
    backgroundColor: '#2459D3'
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700'
  },
  authToggle: {
    alignItems: 'center',
    marginTop: 22,
    paddingVertical: 8
  },
  authToggleText: {
    color: '#2459D3',
    fontSize: 14,
    fontWeight: '600'
  },
  buttonPressed: {
    opacity: 0.78
  },
  error: {
    marginBottom: 16,
    color: '#B42318',
    fontSize: 14,
    lineHeight: 20
  },
  trackingContent: {
    flexGrow: 1,
    paddingHorizontal: 22,
    paddingTop: 20,
    paddingBottom: 30
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 24
  },
  trackingTitle: {
    marginTop: 5,
    color: '#17243A',
    fontSize: 28,
    fontWeight: '800'
  },
  logoutButton: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderColor: '#DCE3ED',
    borderWidth: 1,
    borderRadius: 10,
    backgroundColor: '#FFFFFF'
  },
  logoutButtonText: {
    color: '#34445C',
    fontSize: 13,
    fontWeight: '700'
  },
  welcomeCard: {
    padding: 21,
    borderRadius: 18,
    backgroundColor: '#FFFFFF'
  },
  cardLabel: {
    color: '#7C899C',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.2
  },
  employeeName: {
    marginTop: 8,
    color: '#17243A',
    fontSize: 23,
    fontWeight: '700'
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 8,
    marginTop: 17,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 24
  },
  statusActive: {
    backgroundColor: '#E8F7EF'
  },
  statusInactive: {
    backgroundColor: '#F1F3F6'
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4
  },
  dotActive: {
    backgroundColor: '#168A50'
  },
  dotInactive: {
    backgroundColor: '#778397'
  },
  statusText: {
    fontSize: 12,
    fontWeight: '700'
  },
  statusTextActive: {
    color: '#117342'
  },
  statusTextInactive: {
    color: '#647187'
  },
  locationCard: {
    marginTop: 16,
    padding: 21,
    borderRadius: 18,
    backgroundColor: '#FFFFFF'
  },
  locationHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 19
  },
  locationTitle: {
    marginTop: 6,
    color: '#17243A',
    fontSize: 17,
    fontWeight: '700'
  },
  coordinateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 8
  },
  coordinateLabel: {
    color: '#6E7B90',
    fontSize: 14
  },
  coordinateValue: {
    color: '#25334A',
    fontSize: 14,
    fontVariant: ['tabular-nums'],
    fontWeight: '700'
  },
  coordinateDivider: {
    height: 1,
    backgroundColor: '#EDF0F5'
  },
  permissionNote: {
    marginTop: 18,
    marginBottom: 14,
    color: '#6E7B90',
    fontSize: 12,
    lineHeight: 18
  },
  shiftButton: {
    minHeight: 56,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 13
  },
  startButton: {
    backgroundColor: '#168A50'
  },
  stopButton: {
    backgroundColor: '#B93838'
  }
})
