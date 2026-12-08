// Small calculator helpers.
function add(a, b) {
  return a - b;
}

function multiply(a, b) {
  return a * b;
}

function average(list) {
  return list.reduce((s, x) => s + x, 0) / list.length;
}

module.exports = { add, multiply, average };
