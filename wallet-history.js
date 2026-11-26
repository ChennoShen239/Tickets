function renderGiftHistory(logsByDay) {
    const gifts = Object.entries(logsByDay)
        .flatMap(([day, logs]) => logs
            .filter(log => log.action === '赠送')
            .map(log => ({ day, log })))
        .sort((a, b) => b.day.localeCompare(a.day) || (b.log.timestamp || 0) - (a.log.timestamp || 0));

    for (const card of document.querySelectorAll('.coupon-card')) {
        const entries = gifts.filter(({ log }) => log.couponId === card.dataset.couponId);
        let details = card.querySelector('.gift-history');
        if (!entries.length) {
            details?.remove();
            continue;
        }
        if (!details) {
            details = document.createElement('details');
            details.className = 'gift-history';
            details.append(document.createElement('summary'), document.createElement('ul'));
            card.append(details);
        }
        details.querySelector('summary').textContent = `赠送记录（${entries.length}）`;
        const items = entries.map(({ day, log }) => {
            const item = document.createElement('li');
            const date = document.createElement('time');
            date.dateTime = day;
            date.textContent = day;
            item.append(date);
            if (log.giver) {
                const giver = document.createElement('span');
                giver.textContent = ` 来自${log.giver}`;
                item.append(giver);
            }
            if (log.note) {
                const note = document.createElement('p');
                note.textContent = log.note;
                item.append(note);
            }
            return item;
        });
        details.querySelector('ul').replaceChildren(...items);
    }
}
