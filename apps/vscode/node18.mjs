// Chevrotain calls Object.groupBy, which Node.js has from 21. VS Code 1.82 has Node.js 18.
Object.groupBy ??= (items, keyOf) => {
  const groups = Object.create(null);
  let index = 0;
  for (const item of items) (groups[keyOf(item, index++)] ??= []).push(item);
  return groups;
};
