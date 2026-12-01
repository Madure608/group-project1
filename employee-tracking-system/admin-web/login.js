const loginForm = document.getElementById('loginForm')
const registerForm = document.getElementById('registerForm')
const authMessage = document.getElementById('authMessage')
const authTitle = document.getElementById('authTitle')
const authDescription = document.getElementById('authDescription')
const loginButton = document.getElementById('loginButton')
const registerButton = document.getElementById('registerButton')
const registerLinkContainer = document.getElementById('registerLinkContainer')
let registrationAvailable = false

const setMessage = (message, type = 'danger') => {
  authMessage.className = `alert alert-${type}`
  authMessage.textContent = message
  authMessage.hidden = !message
}

const setMode = registering => {
  loginForm.hidden = registering
  registerForm.hidden = !registering
  registerLinkContainer.hidden = registering || !registrationAvailable
  authTitle.textContent = registering ? 'Create an Admin Account' : 'Admin sign in'
  authDescription.textContent = registering
    ? 'Create the initial administrator account.'
    : 'Sign in to manage your team and locations.'
}

const checkRegistrationAvailability = async () => {
  try {
    const response = await fetch('/api/auth/register-admin/status')
    const result = await response.json().catch(() => ({}))

    if (!response.ok) {
      throw new Error(result.message || 'Unable to check admin registration status.')
    }

    registrationAvailable = result.available === true
    registerLinkContainer.hidden = !registrationAvailable
  } catch (error) {
    registerLinkContainer.hidden = true
    setMessage('Unable to check admin registration availability. Refresh the page and try again.')
  }
}

document.getElementById('showRegisterLink').addEventListener('click', event => {
  event.preventDefault()
  setMessage('')
  setMode(true)
})

document.getElementById('showLoginLink').addEventListener('click', event => {
  event.preventDefault()
  setMessage('')
  setMode(false)
})

loginForm.addEventListener('submit', async event => {
  event.preventDefault()
  setMessage('')
  loginButton.disabled = true
  loginButton.textContent = 'Signing in...'

  const formData = new FormData(loginForm)

  try {
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        email: formData.get('email'),
        password: formData.get('password')
      })
    })
    const result = await response.json().catch(() => ({}))

    if (!response.ok) {
      throw new Error(result.message || 'Unable to sign in. Check your credentials and try again.')
    }

    if (result.role !== 'admin') {
      throw new Error('This account does not have administrator access.')
    }

    if (typeof result.token !== 'string' || !result.token) {
      throw new Error('The server did not return an authentication token.')
    }

    localStorage.setItem('token', result.token)
    window.location.assign('dashboard.html')
  } catch (error) {
    setMessage(error.message === 'Failed to fetch'
      ? 'Unable to reach the server. Please try again later.'
      : error.message)
  } finally {
    loginButton.disabled = false
    loginButton.textContent = 'Sign in'
  }
})

registerForm.addEventListener('submit', async event => {
  event.preventDefault()
  setMessage('')
  registerButton.disabled = true
  registerButton.textContent = 'Creating account...'

  const formData = new FormData(registerForm)

  try {
    const response = await fetch('/api/auth/register-admin', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        name: formData.get('name'),
        email: formData.get('email'),
        password: formData.get('password')
      })
    })
    const result = await response.json().catch(() => ({}))

    if (!response.ok) {
      throw new Error(result.message || 'Unable to create the admin account.')
    }

    registrationAvailable = false
    registerLinkContainer.hidden = true
    document.getElementById('email').value = formData.get('email')
    document.getElementById('password').value = ''
    registerForm.reset()
    setMode(false)
    setMessage('Admin account created. Sign in with your new credentials.', 'success')
  } catch (error) {
    setMessage(error.message === 'Failed to fetch'
      ? 'Unable to reach the server. Please try again later.'
      : error.message)
  } finally {
    registerButton.disabled = false
    registerButton.textContent = 'Create account'
  }
})

checkRegistrationAvailability()
