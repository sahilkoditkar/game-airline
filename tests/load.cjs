// Loads the browser scripts into Node. The engine has no DOM code, so this is all it takes.
for (const f of ['world-data', 'world', 'content', 'sim', 'bot']) require(`../js/${f}.js`);
module.exports = { World, Content, Sim, bot };
