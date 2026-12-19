function switchAuthTab(mode) {
  const isLogin = mode === 'login';
  document.getElementById('tabLogin').classList.toggle('active', isLogin);
  document.getElementById('tabRegister').classList.toggle('active', !isLogin);
  document.getElementById('loginForm').style.display = isLogin ? 'block' : 'none';
  document.getElementById('registerForm').style.display = isLogin ? 'none' : 'block';
  document.getElementById('authAlert').innerHTML = '';
}

async function handleLogin(e) {
  e.preventDefault();
  const alertEl = document.getElementById('authAlert');
  alertEl.innerHTML = '';
  try {
    const data = await apiRequest('/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: document.getElementById('loginEmail').value.trim(),
        password: document.getElementById('loginPassword').value
      })
    });
    TF.setToken(data.token);
    TF.setUser(data.user);
    window.location.href = 'index.html';
  } catch (err) {
    alertEl.innerHTML = `<div class="alert">${escapeHTML(err.message)}</div>`;
  }
}

async function handleRegister(e) {
  e.preventDefault();
  const alertEl = document.getElementById('authAlert');
  alertEl.innerHTML = '';
  try {
    const data = await apiRequest('/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: document.getElementById('regName').value.trim(),
        email: document.getElementById('regEmail').value.trim(),
        password: document.getElementById('regPassword').value
      })
    });
    TF.setToken(data.token);
    TF.setUser(data.user);
    window.location.href = 'index.html';
  } catch (err) {
    alertEl.innerHTML = `<div class="alert">${escapeHTML(err.message)}</div>`;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  if (TF.getToken()) {
    window.location.href = 'index.html';
    return;
  }
  document.getElementById('loginForm').addEventListener('submit', handleLogin);
  document.getElementById('registerForm').addEventListener('submit', handleRegister);
});
