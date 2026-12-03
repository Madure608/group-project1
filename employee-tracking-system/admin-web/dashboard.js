const token = localStorage.getItem('token')
const API_BASE_URL = ''

const readTokenPayload = value => {
  try {
    const parts = value.split('.')

    if (parts.length !== 3) {
      return null
    }

    const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(window.atob(payload))
  } catch (error) {
    return null
  }
}

const tokenPayload = token ? readTokenPayload(token) : null

if (
  !tokenPayload ||
  tokenPayload.role !== 'admin' ||
  (tokenPayload.exp && tokenPayload.exp * 1000 <= Date.now())
) {
  localStorage.removeItem('token')
  window.location.replace('index.html')
} else {
  const employeeList = document.getElementById('employeeList')
  const employeeCount = document.getElementById('employeeCount')
  const historyDate = document.getElementById('historyDate')
  const historyButton = document.getElementById('historyButton')
  const clearHistoryButton = document.getElementById('clearHistoryButton')
  const dashboardMessage = document.getElementById('dashboardMessage')
  const adminForm = document.getElementById('adminForm')
  const adminButton = document.getElementById('adminButton')
  const adminMessage = document.getElementById('adminMessage')
  const connectionDot = document.getElementById('connectionDot')
  const connectionLabel = document.getElementById('connectionLabel')
  const employees = new Map()
  const liveMarkers = new Map()
  let selectedEmployeeId = null
  let historyLayer = null
  let socket = null

  historyDate.value = new Date().toISOString().slice(0, 10)

  const map = L.map('map').setView([6.9271, 79.8612], 12)

  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(map)

  historyLayer = L.layerGroup().addTo(map)

  const showMessage = message => {
    dashboardMessage.textContent = message
    dashboardMessage.hidden = false
  }

  const clearMessage = () => {
    dashboardMessage.textContent = ''
    dashboardMessage.hidden = true
  }

  const showAdminMessage = (message, success = false) => {
    adminMessage.className = `alert small mt-3 mb-0 alert-${success ? 'success' : 'danger'}`
    adminMessage.textContent = message
    adminMessage.hidden = !message
  }

  const setConnectionStatus = (connected, message) => {
    connectionDot.classList.toggle('disconnected', !connected)
    connectionLabel.textContent = message
  }

  const renderEmployees = () => {
    employeeList.replaceChildren()

    const activeEmployees = Array.from(employees.values())
      .filter(employee => employee.isActive !== false)
      .sort((first, second) => first.name.localeCompare(second.name))

    employeeCount.textContent = String(activeEmployees.length)
    historyButton.disabled = !selectedEmployeeId

    if (activeEmployees.length === 0) {
      const emptyState = document.createElement('li')
      emptyState.className = 'list-group-item text-secondary small'
      emptyState.textContent = 'No active employees'
      employeeList.append(emptyState)
      return
    }

    for (const employee of activeEmployees) {
      const item = document.createElement('li')
      item.className = 'list-group-item p-0 border-0'

      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'employee-option list-group-item list-group-item-action d-flex align-items-center gap-2 rounded-2 mb-1'
      button.classList.toggle('active', employee._id === selectedEmployeeId)
      button.setAttribute('aria-pressed', String(employee._id === selectedEmployeeId))

      const status = document.createElement('span')
      status.className = 'employee-dot'
      status.setAttribute('aria-hidden', 'true')

      const details = document.createElement('span')
      details.className = 'd-flex flex-column text-start overflow-hidden'

      const name = document.createElement('span')
      name.className = 'text-truncate fw-medium'
      name.textContent = employee.name

      const email = document.createElement('span')
      email.className = 'text-secondary small text-truncate'
      email.textContent = employee.email || 'Currently online'

      details.append(name, email)
      button.append(status, details)
      button.addEventListener('click', () => {
        selectedEmployeeId = employee._id
        renderEmployees()
      })
      item.append(button)
      employeeList.append(item)
    }
  }

  const upsertEmployee = employee => {
    const existing = employees.get(employee._id) || {}
    employees.set(employee._id, { ...existing, ...employee, isActive: true })
    renderEmployees()
  }

  const setEmployeeInactive = userId => {
    const marker = liveMarkers.get(userId)

    if (marker) {
      map.removeLayer(marker)
      liveMarkers.delete(userId)
    }

    if (selectedEmployeeId === userId) {
      selectedEmployeeId = null
    }

    const employee = employees.get(userId)

    if (!employee) {
      return
    }

    employee.isActive = false
    employees.set(userId, employee)

    renderEmployees()
  }

  const loadActiveEmployees = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/employees/active`, {
        headers: {
          Authorization: `Bearer ${token}`
        }
      })
      const result = await response.json().catch(() => ({}))

      if (response.status === 401 || response.status === 403) {
        localStorage.removeItem('token')
        window.location.replace('index.html')
        return
      }

      if (!response.ok) {
        throw new Error(result.message || 'Unable to load active employees')
      }

      for (const employee of result.employees || []) {
        employees.set(employee._id, { ...employee, isActive: true })
      }

      renderEmployees()
    } catch (error) {
      showMessage(error.message || 'Unable to load active employees')
    }
  }

  const clearHistory = () => {
    historyLayer.clearLayers()
    clearHistoryButton.hidden = true
    clearMessage()
    map.setView([6.9271, 79.8612], 12)
    window.setTimeout(() => map.invalidateSize(), 100)
  }

  const loadHistory = async () => {
    const employee = employees.get(selectedEmployeeId)
    const date = historyDate.value

    if (!employee || !date) {
      showMessage('Select an active employee and a date first.')
      return
    }

    clearMessage()
    historyButton.disabled = true
    historyButton.textContent = 'Loading history...'
    historyLayer.clearLayers()
    clearHistoryButton.hidden = true

    try {
      const query = new URLSearchParams({ date })
      const response = await fetch(
        `${API_BASE_URL}/api/locations/${encodeURIComponent(employee._id)}?${query}`,
        {
          headers: {
            Authorization: `Bearer ${token}`
          }
        }
      )
      const locations = await response.json().catch(() => [])

      if (response.status === 401 || response.status === 403) {
        localStorage.removeItem('token')
        window.location.replace('index.html')
        return
      }

      if (!response.ok) {
        throw new Error(locations.message || 'Unable to load location history')
      }

      if (!Array.isArray(locations) || locations.length === 0) {
        historyLayer.clearLayers()
        clearHistoryButton.hidden = false
        showMessage('No location history was recorded for this employee on that date.')
        return
      }

      historyLayer.clearLayers()
      const coordinates = locations.map(location => [
        location.latitude,
        location.longitude
      ])

      L.polyline(coordinates, {
        color: '#2459d3',
        weight: 5,
        opacity: 0.85
      }).addTo(historyLayer)

      L.marker(coordinates[0])
        .bindPopup(`Start: ${employee.name}`)
        .addTo(historyLayer)

      L.marker(coordinates[coordinates.length - 1])
        .bindPopup(`End: ${employee.name}`)
        .addTo(historyLayer)

      map.fitBounds(L.latLngBounds(coordinates).pad(0.15))
      clearHistoryButton.hidden = false
    } catch (error) {
      showMessage(error.message || 'Unable to load location history')
    } finally {
      historyButton.disabled = !selectedEmployeeId
      historyButton.textContent = 'View History'
    }
  }

  const updateLiveLocation = location => {
    upsertEmployee({
      _id: location.userId,
      name: location.name
    })

    const coordinates = [location.latitude, location.longitude]
    const marker = liveMarkers.get(location.userId)

    if (marker) {
      marker.setLatLng(coordinates)
      marker.setPopupContent(location.name)
      return
    }

    const newMarker = L.marker(coordinates)
      .addTo(map)
      .bindPopup(location.name)

    liveMarkers.set(location.userId, newMarker)
    const activeCoordinates = Array.from(
      liveMarkers.values(),
      activeMarker => activeMarker.getLatLng()
    )
    map.fitBounds(L.latLngBounds(activeCoordinates).pad(0.15), { maxZoom: 12 })
  }

  const connectSocket = () => {
    socket = io(API_BASE_URL, {
      auth: { token },
      path: '/api/socket-io/socket.io',
      transports: ['websocket']
    })

    socket.on('connect', () => {
      setConnectionStatus(true, 'Live updates connected')
    })

    socket.on('disconnect', () => {
      setConnectionStatus(false, 'Live updates disconnected')
    })

    socket.on('connect_error', error => {
      setConnectionStatus(false, error.message || 'Unable to connect to live updates')
    })

    socket.on('receive-location', updateLiveLocation)

    socket.on('employee-status', employee => {
      if (employee.isActive) {
        upsertEmployee({
          _id: employee.userId,
          name: employee.name
        })
      } else {
        setEmployeeInactive(employee.userId)
      }
    })

    socket.on('location-error', result => {
      showMessage(result.message || 'Unable to receive location update')
    })
  }

  document.getElementById('logoutButton').addEventListener('click', () => {
    localStorage.removeItem('token')
    if (socket) {
      socket.disconnect()
    }
    window.location.assign('index.html')
  })

  adminForm.addEventListener('submit', async event => {
    event.preventDefault()
    showAdminMessage('')
    adminButton.disabled = true
    adminButton.textContent = 'Creating admin...'

    const formData = new FormData(adminForm)

    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/admins`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          name: formData.get('name'),
          email: formData.get('email'),
          password: formData.get('password')
        })
      })
      const result = await response.json().catch(() => ({}))

      if (response.status === 401 || response.status === 403) {
        localStorage.removeItem('token')
        window.location.replace('index.html')
        return
      }

      if (!response.ok) {
        throw new Error(result.message || 'Unable to create admin account')
      }

      adminForm.reset()
      showAdminMessage('Admin account created successfully.', true)
    } catch (error) {
      showAdminMessage(error.message === 'Failed to fetch'
        ? 'Unable to reach the server. Please try again later.'
        : error.message)
    } finally {
      adminButton.disabled = false
      adminButton.textContent = 'Create admin'
    }
  })

  historyButton.addEventListener('click', loadHistory)
  clearHistoryButton.addEventListener('click', clearHistory)

  loadActiveEmployees()
  connectSocket()
}
