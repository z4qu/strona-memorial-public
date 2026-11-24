'use strict';
// Silnik turnieju: czyste funkcje (patrz contract.md).
module.exports = {
  ...require('./config'),
  ...require('./roundrobin'),
  ...require('./result'),
  ...require('./standings'),
  ...require('./bracket'),
  ...require('./schedule'),
};
