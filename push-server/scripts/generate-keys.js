#!/usr/bin/env node
// Generuje parę kluczy VAPID (działa bez npm — w obrazie Docker npm jest usunięty).
const webpush = require('web-push');
const k = webpush.generateVAPIDKeys();
console.log('VAPID_PUBLIC_KEY=' + k.publicKey);
console.log('VAPID_PRIVATE_KEY=' + k.privateKey);
