// Turns a copied group member row ("Fabio Rinaldi. Owes you €12.50. Gets back …", "… You owe them
// €3.00. …", "… Settled with you. …") into their balance with you in signed cents (positive: they
// owe you) and stores it as output[NAME].
var text = String(maestro.copiedText || '');
var match = /(Owes you|You owe them) €([0-9.,]+)/.exec(text);
var cents = match ? parseInt(match[2].replace(/[^0-9]/g, ''), 10) : 0;
output[NAME] = match && match[1] === 'You owe them' ? -cents : cents;
