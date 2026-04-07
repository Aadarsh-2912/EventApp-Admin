/**
 * Shared helpers for admin "Upcoming Bookings" table:
 * one row per booking document (service line), with service text like "Venue, +2 others".
 */

function groupFutureByBookingGroup(rows, todayIso) {
    const future = rows.filter((b) => b.eventDate && b.eventDate >= todayIso);
    const groupMap = new Map();
    for (const b of future) {
        const gid = b.bookingGroupId || b.id;
        if (!groupMap.has(gid)) groupMap.set(gid, []);
        groupMap.get(gid).push(b);
    }
    return groupMap;
}

/**
 * One entry per line item, sorted by event date, then group id, then doc id.
 */
function flattenUpcomingRows(groupMap) {
    const flat = [];
    for (const [groupId, list] of groupMap) {
        const sorted = [...list].sort((a, c) => {
            const ed = (a.eventDate || '').localeCompare(c.eventDate || '');
            if (ed !== 0) return ed;
            return String(a.id).localeCompare(String(c.id));
        });
        const n = sorted.length;
        for (const b of sorted) {
            const cat = b.category || '—';
            const service =
                n <= 1 ? cat : `${cat}, +${n - 1} others`;
            flat.push({ groupId, booking: b, service });
        }
    }
    flat.sort((a, b) => {
        const ed = (a.booking.eventDate || '').localeCompare(b.booking.eventDate || '');
        if (ed !== 0) return ed;
        const g = String(a.groupId).localeCompare(String(b.groupId));
        if (g !== 0) return g;
        return String(a.booking.id).localeCompare(String(b.booking.id));
    });
    return flat;
}

function resolveVendorName(b, vendorNameById) {
    const id = b.vendorId;
    if (id && vendorNameById[id]) return vendorNameById[id];
    const key = Object.keys(b).find((k) => k.endsWith('Details'));
    if (key && b[key]) {
        if (b[key].businessName) return b[key].businessName;
        if (b[key].vendorName) return b[key].vendorName;
    }
    return '—';
}

module.exports = {
    groupFutureByBookingGroup,
    flattenUpcomingRows,
    resolveVendorName
};
