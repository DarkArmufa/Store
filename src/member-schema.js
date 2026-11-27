// Preserve canonical login keys while satisfying existing indexes on common field names.
export function memberAliases(nameKey, gmailKey) {
  return { username: nameKey, gmail: gmailKey, email: gmailKey };
}

export function duplicateFields(error) {
  return Object.keys(error.keyPattern || error.keyValue || {});
}

// Only backfill recognizable accounts created by this store. Never touch other
// applications' accounts, delete indexes, change credentials, or merge users.
export async function migrateMemberAliases(users) {
  let repaired = 0, conflicts = 0;
  const cursor = users.find({
    nameKey: { $type: 'string' }, gmailKey: { $type: 'string' },
    $or: [{ username: null }, { gmail: null }, { email: null }],
  }, { projection: { name: 1, nameKey: 1, gmailKey: 1, salt: 1, hash: 1, username: 1, gmail: 1, email: 1 } });
  for await (const user of cursor) {
    if (typeof user.name !== 'string' || !/^[a-zA-Z0-9_]{3,24}$/.test(user.name) ||
        user.name.toLowerCase() !== user.nameKey || !/^[a-z0-9]+@gmail\.com$/.test(user.gmailKey) ||
        typeof user.salt !== 'string' || !/^[a-f0-9]{32}$/i.test(user.salt) ||
        typeof user.hash !== 'string' || !/^[a-f0-9]{128}$/i.test(user.hash)) continue;
    // Set only absent/null fields and check each again atomically, so a concurrent
    // update cannot be overwritten. Independent fields can still be repaired
    // when a different alias conflicts with a legacy index.
    for (const [key, value] of Object.entries(memberAliases(user.nameKey, user.gmailKey))) {
      if (user[key] != null) continue;
      try {
        const result = await users.updateOne({ _id: user._id, nameKey: user.nameKey, gmailKey: user.gmailKey, [key]: null }, { $set: { [key]: value } });
        repaired += result.modifiedCount || 0;
      } catch (e) {
        if (e.code !== 11000) throw e;
        conflicts++;
        console.warn('[mongo] Alias member lama bentrok pada field ' + key + '; akun dan indeks tetap dipertahankan.');
      }
    }
  }
  console.log('[mongo] Sinkronisasi field member: ' + repaired + ' diperbaiki, ' + conflicts + ' konflik.');
  return { repaired, conflicts };
}
