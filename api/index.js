'use strict';

/* Vercel entry point. Every request goes to the same handler as the local server. */

const { handler } = require('../server.js');

module.exports = handler;
