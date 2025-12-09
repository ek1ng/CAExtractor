// bs58 browser version - simplified standalone version
// Based on bs58 library, adapted for browser use

(function (global) {
  'use strict';

  // Base58 alphabet
  const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const ALPHABET_MAP = {};
  for (let i = 0; i < ALPHABET.length; i++) {
    ALPHABET_MAP[ALPHABET.charAt(i)] = i;
  }
  const BASE = 58;

  function encode(buffer) {
    if (buffer.length === 0) return '';
    
    const digits = [0];
    for (let i = 0; i < buffer.length; i++) {
      let carry = buffer[i];
      for (let j = 0; j < digits.length; j++) {
        carry += digits[j] << 8;
        digits[j] = carry % BASE;
        carry = (carry / BASE) | 0;
      }
      while (carry > 0) {
        digits.push(carry % BASE);
        carry = (carry / BASE) | 0;
      }
    }
    
    let string = '';
    for (let k = 0; buffer[k] === 0 && k < buffer.length - 1; k++) {
      string += ALPHABET[0];
    }
    for (let q = digits.length - 1; q >= 0; q--) {
      string += ALPHABET[digits[q]];
    }
    
    return string;
  }

  function decode(string) {
    if (string.length === 0) return new Uint8Array(0);
    
    const bytes = [0];
    for (let i = 0; i < string.length; i++) {
      const value = ALPHABET_MAP[string[i]];
      if (value === undefined) {
        throw new Error('Non-base58 character');
      }
      
      let carry = value;
      for (let j = 0; j < bytes.length; j++) {
        carry += bytes[j] * BASE;
        bytes[j] = carry & 0xff;
        carry >>= 8;
      }
      while (carry > 0) {
        bytes.push(carry & 0xff);
        carry >>= 8;
      }
    }
    
    for (let k = 0; k < string.length && string[k] === ALPHABET[0]; k++) {
      bytes.push(0);
    }
    
    return new Uint8Array(bytes.reverse());
  }

  // Export for browser
  if (typeof window !== 'undefined') {
    window.bs58 = { encode, decode };
  } else if (typeof global !== 'undefined') {
    global.bs58 = { encode, decode };
  } else if (typeof module !== 'undefined' && module.exports) {
    module.exports = { encode, decode };
  }
})(typeof window !== 'undefined' ? window : typeof global !== 'undefined' ? global : this);

