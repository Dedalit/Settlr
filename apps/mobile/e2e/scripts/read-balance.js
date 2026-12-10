// Turns the copied group balance ("You owe €328.85", "You're owed €1,234.50", "You're settled up")
// into a signed number of cents and stores it as output[NAME].
var text = String(maestro.copiedText || '');
var digits = text.replace(/[^0-9]/g, '');
var cents = digits ? parseInt(digits, 10) : 0;
output[NAME] = text.indexOf('You owe') === 0 ? -cents : cents;
