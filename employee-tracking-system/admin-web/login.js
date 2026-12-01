const loginForm = document.getElementById('loginForm')
const loginError = document.getElementById('loginError')
const loginButton = document.getElementById('loginButton')
const API_BASE_URL = 'http://localhost:5001'

loginForm.addEventListener('submit', async event => {
  event.preventDefault()
  loginError.hidden = true
  loginButton.disabled = true
  loginButton.textContent = 'Signing in...'

  const formData = new FormData(loginForm)

  try {
    const response = await fetch(`${API_BASE_URL}/api/auth/login`, {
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
    loginError.textContent = error.message === 'Failed to fetch'
      ? 'Unable to reach the server. Please try again later.'
      : error.message
    loginError.hidden = false
  } finally {
    loginButton.disabled = false
    loginButton.textContent = 'Sign in'
  }
})
