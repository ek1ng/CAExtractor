// @rabbit-company/password-entropy browser version - simplified standalone version
// Based on @rabbit-company/password-entropy library, adapted for browser use

(function (global) {
  'use strict';

  var PasswordEntropy = {};
  
  PasswordEntropy.lcase = "abcdefghijklmnopqrstuvwxyz";
  PasswordEntropy.ucase = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  PasswordEntropy.numb = "1234567890";
  PasswordEntropy.symbol = "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~ ";

  function _includesChar(text, charlist) {
    for (let i = 0; i < text.length; i++) {
      if (charlist.includes(text[i]))
        return true;
    }
    return false;
  }

  function calculate(password) {
    if (typeof password !== "string")
      return 0;
    let pool = 0;
    if (_includesChar(password, PasswordEntropy.lcase))
      pool += PasswordEntropy.lcase.length;
    if (_includesChar(password, PasswordEntropy.ucase))
      pool += PasswordEntropy.ucase.length;
    if (_includesChar(password, PasswordEntropy.numb))
      pool += PasswordEntropy.numb.length;
    if (_includesChar(password, PasswordEntropy.symbol))
      pool += PasswordEntropy.symbol.length;
    if (!_includesChar(password, PasswordEntropy.lcase + PasswordEntropy.ucase + PasswordEntropy.numb + PasswordEntropy.symbol))
      pool += 100;
    if (pool == 0)
      return 0;
    return Math.round(password.length * Math.log(pool) / Math.LN2);
  }

  // Export for browser
  if (typeof window !== 'undefined') {
    window.passwordEntropy = calculate;
  } else if (typeof global !== 'undefined') {
    global.passwordEntropy = calculate;
  } else if (typeof module !== 'undefined' && module.exports) {
    module.exports = calculate;
  }
})(typeof window !== 'undefined' ? window : typeof global !== 'undefined' ? global : this);

