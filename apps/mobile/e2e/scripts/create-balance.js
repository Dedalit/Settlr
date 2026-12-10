// Test setup through the API (local backend only): ${EMAIL} pays a €4.00 expense in ${GROUP} split
// €2.00 / €2.00 with ${MEMBER}, so ${MEMBER} owes ${EMAIL} €2.00 more there. Whatever earlier runs
// or other flows did, there is then something to settle. Stores the ids in output.groupId,
// output.memberId and output.myId.
//   env: EMAIL, PASSWORD, GROUP, MEMBER; optional API_URL, SUPABASE_URL (default: local backend).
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
var headers = { Authorization: 'Bearer ' + session.access_token, 'Content-Type': 'application/json' };

function get(path) {
  return check(http.get(apiUrl + path, { headers: headers }), 'GET ' + path);
}

var me = get('/api/account').user;
var group = get('/api/groups').groups.filter(function (g) {
  return g.name === GROUP;
})[0];
if (!group) throw new Error(EMAIL + ' is not in a group called ' + GROUP);
var member = get('/api/groups/' + group.id).members.filter(function (m) {
  return m.name === MEMBER;
})[0];
if (!member) throw new Error(MEMBER + ' is not in ' + GROUP);

check(
  http.post(apiUrl + '/api/expenses', {
    headers: headers,
    body: JSON.stringify({
      description: 'Maestro setup ' + Date.now(),
      amount: 4,
      paidByUserId: me.id,
      groupId: group.id,
      splits: [
        { userId: me.id, amount: 2 },
        { userId: member.id, amount: 2 },
      ],
    }),
  }),
  'Adding the setup expense',
);

output.myId = me.id;
output.groupId = group.id;
output.memberId = member.id;
