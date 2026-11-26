// --- Firebase 配置 ---
const firebaseConfig = {
  apiKey: "AIzaSyBxzlxj-Sva3kVxhsWHI_2BGHJeYPHGS2s", // 注意：在生产环境中保护好你的 API Key
  authDomain: "tickets-91f95.firebaseapp.com",
  databaseURL: "https://tickets-91f95-default-rtdb.firebaseio.com",
  projectId: "tickets-91f95",
  storageBucket: "tickets-91f95.appspot.com",
  messagingSenderId: "507720843459",
  appId: "1:507720843459:web:d8118e2d4ed09263846276",
  measurementId: "G-BHG904WQPN"
};

const useEmulator = new URLSearchParams(location.search).get('emulator') === '1';
const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
let couponsRef, logsRef, messagesRef;
let connected = false;
let couponsLoaded = false;
let syncError = '';

// --- 全局状态 ---
let currentDate = new Date();
let selectedDate = null; // 格式: YYYY-MM-DD
let localActionLogs = {}; // 缓存从 Firebase 获取的日志 { "YYYY-MM-DD": [log1, log2] }
let allCouponData = {}; // 缓存所有奖券信息 { "couponId": { name: "...", quantity: ... } }

// --- DOM 元素引用 ---
const couponGrids = document.querySelectorAll('.coupon-grid');
const calendarDaysGrid = document.getElementById('calendar-days');
const calendarWeekdaysGrid = document.getElementById('calendar-weekdays');
const currentMonthYearEl = document.getElementById('current-month-year');
const prevMonthBtn = document.getElementById('prev-month');
const nextMonthBtn = document.getElementById('next-month');
const logDisplayArea = document.getElementById('log-display-area');
const selectedDateDisplay = document.getElementById('selected-date-display');
const syncStatus = document.getElementById('sync-status');
const syncedControls = document.getElementById('synced-controls');
const themeToggle = document.getElementById('theme-toggle');
const lightIcon = themeToggle.querySelector('.light-icon');
const darkIcon = themeToggle.querySelector('.dark-icon');
const messageInput = document.getElementById('message-input');
const sendMessageButton = document.getElementById('send-message');
const messageList = document.getElementById('message-list');
const noMessagesIndicator = document.getElementById('no-messages');

function updateSyncStatus() {
    syncedControls.disabled = !connected || !couponsLoaded || Boolean(syncError);
    const message = syncError || (!connected ? '餐券尚未同步，暂时只能浏览。'
        : !couponsLoaded ? '正在读取奖券，暂时只能浏览。' : '');
    syncStatus.textContent = message;
    syncStatus.hidden = !message;
    if (selectedDate) displayLogsForDate(selectedDate);
}

function connectDatabase() {
    try {
        if (useEmulator && !isLoopback) {
            throw new Error('本地模拟器只能在本机页面使用');
        }
        const config = useEmulator ? {
            projectId: 'demo-tickets',
            databaseURL: 'https://demo-tickets-default-rtdb.firebaseio.com'
        } : firebaseConfig;
        firebase.initializeApp(config);
        const db = firebase.database();
        if (useEmulator) db.useEmulator('127.0.0.1', 9000);
        couponsRef = db.ref('coupons');
        logsRef = db.ref('logs');
        messagesRef = db.ref('messages');
        db.ref('.info/connected').on('value', snapshot => {
            connected = snapshot.val() === true;
            updateSyncStatus();
        });
        listenToCouponChanges();
        listenToLogChanges();
        listenToMessageChanges();
    } catch (error) {
        console.error('Firebase initialization failed:', error);
        syncError = '餐券暂时无法加载，请稍后刷新。';
        updateSyncStatus();
    }
}

/**
 * 获取格式化的日期字符串 (YYYY-MM-DD)
 * @param {Date} date - 日期对象
 * @returns {string} - 格式化后的日期字符串，或今天的日期（如果输入无效）
 */
function getFormattedDate(date) {
    if (!(date instanceof Date) || isNaN(date)) {
        console.warn("Invalid date provided to getFormattedDate, using today:", date);
        date = new Date(); // Fallback to today if date is invalid
    }
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

/**
 * 更新特定奖券卡片的数量显示和按钮状态
 * @param {string} couponId - 奖券ID
 * @param {number} quantity - 数量
 */
function updateQuantityDisplay(couponId, quantity) {
    // Find the card across all grids
    const card = document.querySelector(`.coupon-card[data-coupon-id="${couponId}"]`);
    // Firebase can emit the proposed balance before acknowledging the write.
    if (!card || card.dataset.pending) return;

    const quantityEl = card.querySelector('.quantity-display');
    const useBtn = card.querySelector('.use-coupon');

    const numQuantity = Number(quantity);
    const displayQuantity = isNaN(numQuantity) ? 0 : numQuantity; // Default to 0 if NaN

    if (quantityEl) quantityEl.textContent = displayQuantity;

    if (useBtn) useBtn.disabled = displayQuantity <= 0;
}

let feedbackTimer;
function showOperationFeedback(message) {
    const feedback = document.getElementById('operation-feedback');
    feedback.textContent = message;
    feedback.hidden = false;
    clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(() => { feedback.textContent = ''; }, 7000);
}

function openGiftDialog(card) {
    const dialog = document.getElementById('gift-dialog');
    const form = document.getElementById('gift-form');
    const note = document.getElementById('gift-note');
    const giver = document.querySelector('[data-owner][aria-pressed="true"]').dataset.owner;
    const recipient = card.closest('[data-wallet]').dataset.wallet;
    document.getElementById('gift-title').textContent = `送给${recipient}一张${card.dataset.couponName}`;
    form.reset();
    document.getElementById('gift-cancel').onclick = () => dialog.close();
    form.onsubmit = event => {
        event.preventDefault();
        if (!dialog.open) return;
        dialog.close();
        if (syncedControls.disabled) {
            showOperationFeedback('数据库尚未连接，这张券还没送出。');
            return;
        }
        changeBalance(card, { giver, recipient, note: note.value.trim() });
    };
    dialog.showModal();
}

function animateBalanceChange(card, gift) {
    if (document.hidden || card.closest('[hidden]') || !card.animate ||
        matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    if (gift) {
        const number = card.querySelector('.quantity-display');
        number.animate([
            { transform: 'translateY(-4px) scale(1.14)', opacity: 0.55 },
            { transform: 'translateY(1px) scale(.97)', opacity: 1, offset: 0.7 },
            { transform: 'none' }
        ], { id: 'balance-stamp', duration: 190, easing: 'ease-out' });
        return;
    }

    // The old stub peels away over the live balance. Its controls are decorative.
    card.querySelector('.torn-stub')?.remove();
    const tear = card.querySelector('.ticket-stub').cloneNode(true);
    tear.classList.add('torn-stub');
    tear.inert = true;
    tear.setAttribute('aria-hidden', 'true');
    card.append(tear);
    const motion = tear.animate([
        { transform: 'none', opacity: 1 },
        { transform: 'translate(3px, 1px) rotate(1.5deg)', opacity: 1, offset: 0.3 },
        { transform: 'translate(15px, 5px) rotate(6deg)', opacity: 0 }
    ], { id: 'ticket-tear', duration: 250, easing: 'ease-in' });
    motion.onfinish = motion.oncancel = () => tear.remove();
}

async function changeBalance(card, gift = null) {
    if (syncedControls.disabled || card.dataset.pending) return;
    card.dataset.pending = 'true';
    const { couponId, couponName } = card.dataset;
    const quantityRef = couponsRef.child(couponId).child('quantity');
    const now = new Date();
    const day = getFormattedDate(now);
    const time = now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    const description = gift
        ? `${gift.giver}送给${gift.recipient}一张${couponName}${gift.note ? '：「' + gift.note + '」' : ''}`
        : `使用了一张${couponName}`;
    const entry = {
        timestamp: firebase.database.ServerValue.TIMESTAMP,
        couponId,
        action: gift ? '赠送' : '使用',
        message: `${time} · ${description}`,
        ...(gift || {})
    };
    let saved = false;
    try {
        if (gift) {
            // ServerValue.increment treats legacy numeric strings as zero.
            if (typeof allCouponData[couponId]?.quantity === 'string') {
                await quantityRef.transaction(q => typeof q === 'string' ? Number(q) || 0 : undefined);
            }
            const key = logsRef.child(day).push().key;
            await couponsRef.root.update({
                [`coupons/${couponId}/quantity`]: firebase.database.ServerValue.increment(1),
                [`logs/${day}/${key}`]: entry
            });
            showOperationFeedback(`已送给${gift.recipient}一张${couponName}。`);
        } else {
            const result = await quantityRef.transaction(q => Number(q) >= 1 ? Number(q) - 1 : undefined);
            if (!result.committed) {
                showOperationFeedback(`${couponName}已用完。`);
                return;
            }
            const balance = result.snapshot.val();
            try {
                await logsRef.child(day).push(entry);
                showOperationFeedback(`已使用一张${couponName}，还剩 ${balance} 张。`);
            } catch (error) {
                console.error('Could not save coupon log:', error);
                showOperationFeedback(`余额已扣减，还剩 ${balance} 张。日历记录保存失败。`);
                return;
            }
        }
        saved = true;
    } catch (error) {
        console.error('Coupon update failed:', error);
        showOperationFeedback('这次操作未能保存，请稍后重试。');
    } finally {
        delete card.dataset.pending;
        if (saved) animateBalanceChange(card, gift);
        updateQuantityDisplay(couponId, allCouponData[couponId]?.quantity ?? 0);
    }
}

// --- Calendar Rendering and Log Display ---

/**
 * 渲染指定月份的日历
 */
function renderCalendar() {
    if (!calendarDaysGrid || !calendarWeekdaysGrid || !currentMonthYearEl) return; // Guard clause

    calendarDaysGrid.innerHTML = ''; // Clear previous days
    calendarWeekdaysGrid.innerHTML = ''; // Clear previous weekdays
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth(); // 0-indexed

    // Display current month and year
    currentMonthYearEl.textContent = `${year}年${month + 1}月`;

    // Render weekdays (Mon-Sun)
    const weekdays = ['一', '二', '三', '四', '五', '六', '日'];
    weekdays.forEach(day => {
        const weekdayEl = document.createElement('div');
        weekdayEl.classList.add('calendar-weekday');
        weekdayEl.textContent = day;
        calendarWeekdaysGrid.appendChild(weekdayEl);
    });

    // Calculate calendar grid start day
    const firstDayOfMonth = new Date(year, month, 1);
    const lastDayOfMonth = new Date(year, month + 1, 0);
    const daysInMonth = lastDayOfMonth.getDate();

    // Adjust start day: 0 (Sun) -> 6, 1 (Mon) -> 0, ..., 6 (Sat) -> 5
    let startDayIndex = firstDayOfMonth.getDay();
    startDayIndex = (startDayIndex === 0) ? 6 : startDayIndex - 1;

    const today = new Date();
    const todayStr = getFormattedDate(today);

    // Render days from the previous month
    const lastDayOfPrevMonth = new Date(year, month, 0);
    const daysInPrevMonth = lastDayOfPrevMonth.getDate();
    for (let i = startDayIndex - 1; i >= 0; i--) {
        const day = daysInPrevMonth - i;
        const date = new Date(year, month - 1, day);
        const dateStr = getFormattedDate(date);
        const dayEl = createDayElement(day, dateStr, ['other-month']);
        calendarDaysGrid.appendChild(dayEl);
    }

    // Render days of the current month
    for (let day = 1; day <= daysInMonth; day++) {
        const date = new Date(year, month, day);
        const dateStr = getFormattedDate(date);
        const classes = [];
        if (dateStr === todayStr) classes.push('today');
        if (dateStr === selectedDate) classes.push('selected');
         // Check localActionLogs cache for logs on this date
        if (localActionLogs[dateStr] && localActionLogs[dateStr].length > 0) {
            classes.push('has-log');
        }
        const dayEl = createDayElement(day, dateStr, classes);
        calendarDaysGrid.appendChild(dayEl);
    }

    // Render days from the next month to fill the grid (usually 42 cells)
    const totalCells = calendarDaysGrid.children.length;
    const nextMonthDaysNeeded = (totalCells < 35 ? 35 : 42) - totalCells; // Ensure 5 or 6 rows
    for (let i = 1; i <= nextMonthDaysNeeded; i++) {
         const date = new Date(year, month + 1, i);
         const dateStr = getFormattedDate(date);
         const dayEl = createDayElement(i, dateStr, ['other-month']);
         calendarDaysGrid.appendChild(dayEl);
    }
}

/**
 * 创建日历中的单个日期元素
 * @param {number} dayNumber - 日期数字
 * @param {string} dateStr - YYYY-MM-DD 格式的日期字符串
 * @param {string[]} classes - 要添加到元素的 CSS 类数组
 * @returns {HTMLDivElement} - 创建的日期元素
 */
function createDayElement(dayNumber, dateStr, classes = []) {
    const inMonth = !classes.includes('other-month');
    const dayEl = document.createElement(inMonth ? 'button' : 'span');
    dayEl.classList.add('calendar-day', ...classes);
    dayEl.textContent = dayNumber;
    dayEl.dataset.date = dateStr; // Store date string for easy access

    // Add click listener only for days in the current month
    if (inMonth) {
        dayEl.addEventListener('click', handleDateClick);
        dayEl.type = 'button';
        dayEl.setAttribute('aria-label', `${dateStr} ${localActionLogs[dateStr] ? '(有记录)' : ''}`);
    } else {
         dayEl.setAttribute('aria-disabled', 'true');
    }

    return dayEl;
}

/**
 * 处理日历日期点击事件
 * @param {Event} event
 */
function handleDateClick(event) {
    const target = event.currentTarget; // Use currentTarget for the element the listener is attached to
    const clickedDateStr = target.dataset.date;
    if (!clickedDateStr || !selectedDateDisplay) return; // Guard clause

    // Update selected date state
    selectedDate = clickedDateStr;

    // Update UI
    selectedDateDisplay.textContent = clickedDateStr; // Update display below calendar
    renderCalendar(); // Re-render to apply 'selected' class
    displayLogsForDate(clickedDateStr); // Show logs for the new date
}

/**
 * 显示指定日期的日志
 * @param {string} dateStr - YYYY-MM-DD 格式的日期字符串
 */
function displayLogsForDate(dateStr) {
    if (!logDisplayArea) return; // Guard clause

    logDisplayArea.innerHTML = ''; // Clear previous logs
    const logs = localActionLogs[dateStr];

    if (logs && logs.length > 0) {
        // Sort logs by timestamp (descending - newest first)
        // Ensure timestamp is a number before sorting
        const sortedLogs = [...logs].sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0));

        sortedLogs.forEach(logData => {
            if (logData && logData.message) {
                const logEl = document.createElement('div');
                logEl.classList.add('log-entry');
                logEl.textContent = logData.message;
                logDisplayArea.appendChild(logEl);
            }
        });
    } else {
        // Display message if no logs found for the date
        const empty = document.createElement('p');
        empty.textContent = syncedControls.disabled ? '奖券记录尚未同步。' : '这一天没有奖券记录。';
        logDisplayArea.appendChild(empty);
    }
}

// --- Message Board Functions ---

/**
 * 发送新留言或回复
 * @param {string} messageId - null for new message, parent message ID for reply
 * @param {HTMLInputElement} inputElement - The input field containing the message/reply
 */
function sendMessageOrReply(messageId = null, inputElement) {
     if (!inputElement) return; // Guard clause

    const message = inputElement.value.trim();
    const speakerRadio = document.querySelector('input[name="speaker"]:checked');
    const speaker = speakerRadio ? speakerRadio.value : '未知'; // Default speaker if radio not found

    if (!message) {
        alert('请输入内容！');
        inputElement.focus();
        return;
    }

    const messageData = {
        speaker: speaker,
        message: message,
        timestamp: firebase.database.ServerValue.TIMESTAMP
    };

    let targetRef;
    if (messageId) {
        // This is a reply
        targetRef = messagesRef.child(messageId).child('replies');
    } else {
        // This is a new message
        targetRef = messagesRef;
    }

    targetRef.push(messageData).then(() => {
        inputElement.value = ''; // Clear input on success
        if (messageId) {
            // If it was a reply, hide the reply input area
            const replyContainer = inputElement.closest('.reply-container');
            if (replyContainer) {
                replyContainer.classList.add('hidden');
            }
        }
    }).catch(error => {
        console.error("Error sending message/reply:", error);
        alert('发送失败，请检查网络连接或稍后重试。');
    });
}

/**
 * 删除留言或回复
 * @param {string} messageId - ID of the message or the parent message of the reply
 * @param {string|null} replyId - ID of the reply to delete, or null to delete the message
 */
function deleteMessageOrReply(messageId, replyId = null) {
    if (!messageId) return; // Guard clause

    const confirmationText = replyId ? '确定要删除这条回复吗？' : '确定要删除这条留言及其所有回复吗？';
    if (!confirm(confirmationText)) {
        return; // User cancelled
    }

    let targetRef;
    if (replyId) {
         if (!messagesRef.child(messageId).child('replies').child(replyId)) return; // Check if exists
        targetRef = messagesRef.child(messageId).child('replies').child(replyId);
    } else {
         if (!messagesRef.child(messageId)) return; // Check if exists
        targetRef = messagesRef.child(messageId);
    }

    targetRef.remove()
        .then(() => {
            console.log(`Successfully deleted ${replyId ? 'reply' : 'message'}: ${replyId || messageId}`);
            // UI update will be handled by 'child_removed' listener
        })
        .catch(error => {
            console.error("Error deleting message/reply:", error);
            alert('删除失败，请稍后重试。');
        });
}

/**
 * 创建留言的 DOM 元素
 * @param {object} messageData - 留言数据
 * @param {string} messageId - 留言 ID
 * @returns {HTMLDivElement | null} - 创建的留言元素或 null（如果数据无效）
 */
function createMessageElement(messageData, messageId) {
    if (!messageData || !messageId) return null; // Basic validation

    const speaker = messageData.speaker || '未知';
    const message = messageData.message || '';
    const timestampValue = messageData.timestamp;
    let timestamp = '未知时间';
    if (timestampValue && !isNaN(Number(timestampValue))) {
        timestamp = new Date(Number(timestampValue)).toLocaleString('zh-CN', {
            year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit'
        });
    }

    const messageDiv = document.createElement('div');
    messageDiv.className = 'message-item';
    messageDiv.dataset.messageId = messageId;

    // Reply Button
    const replyButton = document.createElement('button');
    replyButton.className = 'reply-button';
    replyButton.textContent = '回复';
    replyButton.onclick = () => {
        const replyContainer = messageDiv.querySelector('.reply-container');
        if (replyContainer) { // Check if exists
            replyContainer.classList.toggle('hidden');
            if (!replyContainer.classList.contains('hidden')) {
                const input = replyContainer.querySelector('input');
                if (input) input.focus();
            }
        }
    };

    // Delete Button
    const deleteButton = document.createElement('button');
    deleteButton.className = 'delete-button';
    deleteButton.textContent = '删除';
    deleteButton.onclick = () => deleteMessageOrReply(messageId);

    // Reply Input Container
    const replyContainer = document.createElement('div');
    replyContainer.className = 'reply-container hidden';

    const replyInput = document.createElement('input');
    replyInput.type = 'text';
    replyInput.placeholder = '输入回复...';
    replyInput.onkeypress = (e) => { if (e.key === 'Enter') sendReplyButton.click(); }; // Enter to send

    const replyButtonContainer = document.createElement('div');
    replyButtonContainer.className = 'reply-actions';

    const sendReplyButton = document.createElement('button');
    sendReplyButton.className = 'send-reply-button';
    sendReplyButton.textContent = '发送';
    sendReplyButton.onclick = () => sendMessageOrReply(messageId, replyInput);

    const cancelReplyButton = document.createElement('button');
    cancelReplyButton.className = 'cancel-reply-button';
    cancelReplyButton.textContent = '取消';
    cancelReplyButton.onclick = () => {
        replyContainer.classList.add('hidden');
        replyInput.value = '';
    };

    replyButtonContainer.append(sendReplyButton, cancelReplyButton);
    replyContainer.append(replyInput, replyButtonContainer);

    // Replies List Container
    const repliesContainer = document.createElement('div');
    repliesContainer.className = 'replies-container';

    // Assemble Message Div
    messageDiv.innerHTML = `
        <div class="message-header">
            <span class="message-speaker ${speaker === '楚楚' ? 'chuchu' : 'gao'}"></span>
            <span class="message-timestamp">${timestamp}</span>
        </div>
        <p class="message-text"></p>
        <div class="message-actions">
            </div>
    `;

    messageDiv.querySelector('.message-speaker').textContent = speaker;
    messageDiv.querySelector('.message-text').textContent = message;

    // Append buttons and containers
    const actionsContainer = messageDiv.querySelector('.message-actions');
    if (actionsContainer) { // Check if exists
         actionsContainer.append(replyButton, deleteButton);
    }
    messageDiv.append(repliesContainer, replyContainer); // Append replies list and input area

    // Render existing replies
    if (messageData.replies) {
        Object.entries(messageData.replies).forEach(([replyId, replyData]) => {
            const replyDiv = createReplyElement(replyData, messageId, replyId);
            if (replyDiv) repliesContainer.appendChild(replyDiv); // Append only if valid
        });
    }
     // Hide border if no replies initially
    repliesContainer.style.display = repliesContainer.children.length > 0 ? 'block' : 'none';


    return messageDiv;
}

/**
 * 创建回复的 DOM 元素
 * @param {object} replyData - 回复数据
 * @param {string} messageId - 父留言 ID
 * @param {string} replyId - 回复 ID
 * @returns {HTMLDivElement | null} - 创建的回复元素或 null
 */
function createReplyElement(replyData, messageId, replyId) {
     if (!replyData || !messageId || !replyId) return null; // Basic validation

    const speaker = replyData.speaker || '未知';
    const message = replyData.message || '';
    const timestampValue = replyData.timestamp;
    let timestamp = '未知时间';
    if (timestampValue && !isNaN(Number(timestampValue))) {
        timestamp = new Date(Number(timestampValue)).toLocaleString('zh-CN', {
             month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
        });
    }

    const replyDiv = document.createElement('div');
    replyDiv.className = 'reply-item';
    replyDiv.dataset.replyId = replyId;

    // Delete Button for Reply
    const deleteReplyButton = document.createElement('button');
    deleteReplyButton.className = 'delete-button';
    deleteReplyButton.textContent = '删除';
    deleteReplyButton.onclick = () => deleteMessageOrReply(messageId, replyId);

    replyDiv.innerHTML = `
        <div class="message-header">
            <span class="message-speaker ${speaker === '楚楚' ? 'chuchu' : 'gao'}"></span>
            <div class="reply-meta">
                <span class="reply-timestamp">${timestamp}</span>
                </div>
        </div>
        <p class="reply-text"></p>
    `;

    replyDiv.querySelector('.message-speaker').textContent = speaker;
    replyDiv.querySelector('.reply-text').textContent = message;

    // Append delete button
    const timestampContainer = replyDiv.querySelector('.reply-meta');
     if (timestampContainer) { // Check if exists
         timestampContainer.appendChild(deleteReplyButton);
     }

    return replyDiv;
}

// --- Firebase Data Listeners ---

/**
 * 监听奖券数据的变化
 */
function listenToCouponChanges() {
    couponsRef.on('value', (snapshot) => {
        const couponsData = snapshot.val();
        allCouponData = couponsData || {}; // Update global cache

        if (couponsData) {
            // Update existing cards based on Firebase data
            Object.keys(couponsData).forEach(couponId => {
                const couponInfo = couponsData[couponId];
                if (couponInfo) { // Check if couponInfo exists
                     const quantity = couponInfo.quantity ?? 0;
                     updateQuantityDisplay(couponId, quantity);
                     // Ensure name is cached
                     if (!allCouponData[couponId]) allCouponData[couponId] = {};
                     allCouponData[couponId].name = couponInfo.name || couponId;
                }
            });

            // Check for cards in HTML that are NOT in Firebase (e.g., newly added card)
            document.querySelectorAll('.coupon-card').forEach(card => {
                const couponId = card.dataset.couponId;
                const couponName = card.dataset.couponName || `未命名奖券 ${couponId}`;
                if (couponId && !couponsData[couponId]) {
                    console.log(`Initializing missing coupon "${couponId}" in Firebase.`);
                    // Add to Firebase with quantity 0
                    couponsRef.child(couponId).set({
                        name: couponName,
                        quantity: 0
                    }).then(() => {
                        updateQuantityDisplay(couponId, 0); // Update UI after successful set
                        // Add to local cache as well
                        if (!allCouponData[couponId]) allCouponData[couponId] = {};
                        allCouponData[couponId] = { name: couponName, quantity: 0 };
                    }).catch(error => console.error(`Error initializing coupon ${couponId}:`, error));
                } else if (couponId && couponsData[couponId] && !allCouponData[couponId]?.name) {
                     // Ensure name is cached even if quantity exists
                     allCouponData[couponId].name = couponsData[couponId]?.name || couponName;
                }
            });
        } else {
            // No coupons data at all in Firebase, initialize all cards from HTML
            console.log("No 'coupons' data found in Firebase. Initializing from HTML...");
            const initialCoupons = {};
            document.querySelectorAll('.coupon-card').forEach(card => {
                const couponId = card.dataset.couponId;
                const couponName = card.dataset.couponName || `未命名奖券 ${couponId}`;
                if (couponId) {
                    initialCoupons[couponId] = { name: couponName, quantity: 0 };
                }
            });
            if (Object.keys(initialCoupons).length > 0) {
                couponsRef.set(initialCoupons).then(() => {
                    console.log("Initial coupon data set from HTML.");
                    allCouponData = { ...initialCoupons }; // Update cache (use spread for new object)
                    Object.keys(initialCoupons).forEach(id => updateQuantityDisplay(id, 0));
                }).catch(error => console.error("Error setting initial coupons:", error));
            }
        }
        couponsLoaded = true;
        updateSyncStatus();
    }, (error) => {
        console.error("Firebase coupon data read failed:", error);
        syncError = '餐券暂时无法加载，请稍后刷新。';
        updateSyncStatus();
    });
}

/**
 * 监听日志数据的变化
 */
function listenToLogChanges() {
    logsRef.on('value', (snapshot) => {
        const logsData = snapshot.val();
        localActionLogs = {}; // Reset local cache
        if (logsData) {
            Object.keys(logsData).forEach(dateStr => {
                const dateLogsFirebase = logsData[dateStr];
                // Ensure logs for the date are stored as an array
                if (dateLogsFirebase && typeof dateLogsFirebase === 'object') {
                    // Validate date string format (basic check)
                    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
                         localActionLogs[dateStr] = Object.values(dateLogsFirebase)
                             .filter(log => log && typeof log === 'object'); // Filter out invalid entries
                    } else {
                        console.warn(`Invalid date format found in logs key: ${dateStr}`);
                    }
                }
            });
        }
        renderGiftHistory(localActionLogs);
        renderCalendar();
        // If a date is currently selected, refresh its log display
        if (selectedDate) {
            displayLogsForDate(selectedDate);
        }
    }, (error) => {
        console.error("Firebase log data read failed:", error);
        // Optionally inform the user about the log loading issue
    });
}

/**
 * 监听留言数据的变化 (child_added, child_removed, child_changed for replies)
 */
function listenToMessageChanges() {
     if (!messagesRef || !messageList) return; // Guard clause
     messagesRef.off(); // Remove previous listeners before attaching new ones

    // Listen for new messages
    const orderedMessages = messagesRef.orderByChild('timestamp');
    orderedMessages.on('child_added', (snapshot) => {
        const messageData = snapshot.val();
        const messageId = snapshot.key;
        // Add only if data exists and element doesn't already exist
        if (messageData && !document.querySelector(`.message-item[data-message-id="${messageId}"]`)) {
            const messageElement = createMessageElement(messageData, messageId);
            if (messageElement) { // Check if element creation was successful
                // Prepend new messages to show newest first
                messageList.insertBefore(messageElement, messageList.firstChild);
            }
        }
    }, (error) => {
         console.error("Firebase message child_added listener error:", error);
    });

    orderedMessages.on('value', snapshot => {
        noMessagesIndicator.hidden = snapshot.exists();
        noMessagesIndicator.textContent = useEmulator ? '暂无测试留言。' : '暂无留言。';
    }, () => {
        noMessagesIndicator.hidden = false;
        noMessagesIndicator.textContent = '留言读取失败，请检查连接和读取权限。';
    });

    // Listen for message removal
    messagesRef.on('child_removed', (snapshot) => {
        const messageId = snapshot.key;
        const messageElement = document.querySelector(`.message-item[data-message-id="${messageId}"]`);
        if (messageElement) {
            messageElement.remove();
        }
    }, (error) => {
         console.error("Firebase message child_removed listener error:", error);
    });

    // Listen for changes within a message (primarily for replies)
    messagesRef.on('child_changed', (snapshot) => {
        const messageData = snapshot.val();
        const messageId = snapshot.key;
        const messageElement = document.querySelector(`.message-item[data-message-id="${messageId}"]`);

        if (messageElement && messageData) { // Check if messageData exists
            const repliesContainer = messageElement.querySelector('.replies-container');
            if (repliesContainer) { // Check if container exists
                repliesContainer.innerHTML = ''; // Clear existing replies

                if (messageData.replies) {
                    // Sort replies by timestamp before rendering (optional, but good practice)
                    const sortedReplies = Object.entries(messageData.replies)
                        .filter(([,reply]) => reply && typeof reply === 'object') // Filter invalid replies
                        .sort(([, a], [, b]) => (a.timestamp || 0) - (b.timestamp || 0)); // Ascending

                    sortedReplies.forEach(([replyId, replyData]) => {
                         const replyElement = createReplyElement(replyData, messageId, replyId);
                         if (replyElement) repliesContainer.appendChild(replyElement); // Append only if valid
                    });
                }
                // Show/hide replies container based on content
                repliesContainer.style.display = repliesContainer.children.length > 0 ? 'block' : 'none';
            }
        } else if (messageElement && !messageData) {
             // Handle case where message data becomes null (e.g., deleted entirely)
             messageElement.remove();
        }
    }, (error) => {
         console.error("Firebase message child_changed listener error:", error);
    });
}


function initializeWallet() {
    const ownerButtons = Array.from(document.querySelectorAll('[data-owner]'));
    const wallets = document.querySelectorAll('[data-wallet]');
    const switchButton = document.getElementById('gift-switch');
    const heading = document.getElementById('wallet-heading');
    const personLabel = document.getElementById('wallet-person-label');
    let owner = localStorage.getItem('tickets-owner');
    let gifting = false;

    function showWallet() {
        const chosen = ownerButtons.some(button => button.dataset.owner === owner);
        const recipient = ownerButtons.find(button => button.dataset.owner !== owner)?.dataset.owner;
        const shown = gifting ? recipient : owner;
        document.body.dataset.gifting = String(gifting);
        for (const button of ownerButtons) {
            button.setAttribute('aria-pressed', String(button.dataset.owner === owner));
        }
        for (const wallet of wallets) {
            wallet.hidden = !chosen || wallet.dataset.wallet !== shown;
        }
        personLabel.textContent = chosen ? '当前使用者' : '这部手机是谁在用？';
        heading.hidden = switchButton.hidden = !chosen;
        if (!chosen) return;
        heading.textContent = gifting ? '送给' + recipient : owner + '的餐券';
        switchButton.textContent = gifting ? '返回我的餐券' : '送餐券给' + recipient;
        switchButton.setAttribute('aria-pressed', String(gifting));
        const speaker = document.querySelector('input[name="speaker"][value="' + owner + '"]');
        if (speaker) speaker.checked = true;
    }

    for (const button of ownerButtons) {
        button.addEventListener('click', () => {
            owner = button.dataset.owner;
            localStorage.setItem('tickets-owner', owner);
            gifting = false;
            showWallet();
        });
    }
    switchButton.addEventListener('click', () => {
        gifting = !gifting;
        showWallet();
    });
    showWallet();
}

// --- Initialization and Event Listeners ---
function initializePage() {
    document.getElementById('shared-notes').hidden = !useEmulator;
    initializeWallet();
    // Theme setup
    const savedTheme = localStorage.getItem('theme') || 'light';
    document.documentElement.setAttribute('data-theme', savedTheme);
    lightIcon.classList.toggle('hidden', savedTheme === 'dark');
    darkIcon.classList.toggle('hidden', savedTheme === 'light');

    themeToggle.addEventListener('click', () => {
        const currentTheme = document.documentElement.getAttribute('data-theme');
        const newTheme = currentTheme === 'light' ? 'dark' : 'light';
        document.documentElement.setAttribute('data-theme', newTheme);
        localStorage.setItem('theme', newTheme);
        lightIcon.classList.toggle('hidden');
        darkIcon.classList.toggle('hidden');
    });

    // Coupon Card Buttons (Event Delegation on ALL Grids)
    couponGrids.forEach(grid => {
        grid.addEventListener('click', event => {
            const button = event.target.closest('.give-coupon, .use-coupon');
            if (!button || button.matches(':disabled')) return;
            const card = button.closest('.coupon-card');
            if (card.dataset.pending) return;
            if (button.classList.contains('give-coupon')) {
                openGiftDialog(card);
            } else {
                changeBalance(card);
            }
        });
    });


    // Calendar Navigation
    prevMonthBtn.addEventListener('click', () => {
        currentDate.setMonth(currentDate.getMonth() - 1, 1);
        renderCalendar();
    });
    nextMonthBtn.addEventListener('click', () => {
        currentDate.setMonth(currentDate.getMonth() + 1, 1);
        renderCalendar();
    });

    // Message Sending
    sendMessageButton.addEventListener('click', () => sendMessageOrReply(null, messageInput));
    messageInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            // Prevent default form submission if inside a form
            e.preventDefault();
            sendMessageOrReply(null, messageInput);
        }
    });

    renderCalendar();

}

initializePage();
document.addEventListener('DOMContentLoaded', connectDatabase);
