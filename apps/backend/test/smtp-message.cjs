const assert = require('node:assert/strict');
// Decode the actual RFC5322 DATA captured by the SMTP peer, never the DB payload.
function smtpText(data) {
  const split = data.indexOf('\r\n\r\n');
  assert(split > 0, 'Expected SMTP MIME header/body separator');
  const headers = data.slice(0, split), body = data.slice(split + 4);
  assert.match(headers, /Content-Type: text\/plain; charset=UTF-8/i);
  assert.match(headers, /Content-Transfer-Encoding: base64/i);
  assert(body.split('\r\n').every(line => line.length <= 76));
  return Buffer.from(body.replace(/\r\n/g, ''), 'base64').toString('utf8');
}
module.exports = { smtpText };
