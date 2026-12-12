// Test setup through the API (local backend only): the first friend and the first group of ${EMAIL},
// in output.friendId, output.friendName, output.groupId and output.groupName.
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

function get(path) {
  return check(http.get(apiUrl + path, { headers: { Authorization: 'Bearer ' + session.access_token } }), 'GET ' + path);
}

var friend = get('/api/friends').friends[0];
var group = get('/api/groups').groups[0];
if (!friend || !group) throw new Error(EMAIL + ' needs a friend and a group');

output.friendId = friend.id;
output.friendName = friend.name;
output.groupId = group.id;
output.groupName = group.name;
