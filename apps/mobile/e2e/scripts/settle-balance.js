// Through the API (local backend only): records a payment that settles ${EMAIL}'s whole overall balance
// with user output.memberId, as if it happened on another device.
//   env: EMAIL, PASSWORD; optional API_URL, SUPABASE_URL (default: local backend).
var apiUrl = typeof API_URL !== 'undefined' && API_URL ? API_URL : 'http://127.0.0.1:8787';
var authUrl = typeof SUPABASE_URL !== 'undefined' && SUPABASE_URL ? SUPABASE_URL : 'http://127.0.0.1:54321';

function check(response, what) {
  if (!response.ok) throw new Error(what + ' failed: ' + response.status + ' ' + response.body);
  return json(response.body);
}

var session = check(
  http.post(authUrl + '/auth/v1/token?grant_type=password', {
    headers: { 'Content-Type': 'application/json', apikey: 'local' },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  }),
  'Signing in as ' + EMAIL,
);

check(
  http.post(apiUrl + '/api/settlements', {
    headers: { Authorization: 'Bearer ' + session.access_token, 'Content-Type': 'application/json' },
    // The API caps the amount at what's owed.
    body: JSON.stringify({ payeeId: output.memberId, amount: 99999 }),
  }),
  'Settling the balance',
);
