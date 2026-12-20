# مدل داده پیشنهادی — روزنگار ۲.۰ (نسخه ۱ طرح)

این مدل طوری طراحی شده که (الف) با داده فعلی سازگار باشد، (ب) در مرحله ۴ بدون تغییر مفاهیم به PostgreSQL منتقل شود، (ج) همگام‌سازی بین دستگاه‌ها را ممکن کند.

## ۱. قواعد مشترک همه موجودیت‌ها

| فیلد | نوع | توضیح |
|---|---|---|
| `id` | string | شناسه یکتا: پیشوند نوع + UUID، مثل `tsk_9f2c...`. داده‌های قدیمی نگاشت می‌شوند (`t_1` ← `tsk_t_1` تا پیوندها نشکنند) |
| `schemaVersion` | number | نسخه مدل داده در سطح کل بسته داده (فعلاً `2`) |
| `createdAt` | ISO datetime | زمان ساخت (برای داده‌ای که ندارد: زمان اولین مهاجرت) |
| `updatedAt` | ISO datetime | زمان آخرین تغییر؛ مبنای حل تعارض همگام‌سازی |
| `deletedAt` | ISO datetime \| null | حذف نرم؛ رکورد تا ۳۰ روز قابل بازیابی است |
| `revision` | number | شمارنده تغییر هر رکورد |
| `archivedAt` | ISO datetime \| null | آرشیو (برای موجودیت‌هایی که آرشیو دارند) |

## ۲. پوشش داده (Envelope)

ساختار ذخیره‌سازی پیشنهادی (هم در localStorage نسخه آفلاین و هم در پاسخ API):

```
{
  "schemaVersion": 2,
  "meta": { "deviceId": "...", "exportedAt": "...", "appVersion": "2.0.0" },
  "data": {
    "users": [...],
    "areas": [...],
    "projects": [...],
    "goals": [...],
    "tasks": [...],
    "ideas": [...],
    "notes": [...],
    "events": [...],
    "habits": [...],
    "habitEntries": [...],
    "inbox": [...],
    "attachments": [...],
    "assistantMemory": [...],
    "changeLog": [...],
    "notifications": [...],
    "waterLog": {...},
    "settings": {...}
  },
  "uiState": { "activeTab": "home", "calendarView": "month", ... }
}
```

`uiState` در پشتیبان و همگام‌سازی شرکت نمی‌کند.

## ۳. موجودیت‌ها

### ۳.۱. Area (حوزه زندگی) — جایگزین Category

```
{ id, name, scope: "personal"|"work"|"unassigned", color, icon, order, isIdeaArea?: bool, ...common }
```
نه حوزه پیش‌فرض ۱.۰ نگاشت می‌شوند:
- کاری: `work`, `industrial`, `meetings`, `finance`
- شخصی: `personal`, `study`, `family`, `shopping`
- بدون تفکیک: `ideas` (با `isIdeaArea: true`)

### ۳.۲. Task

فیلدهای ۱.۰ حفظ می‌شوند و این فیلدها اضافه می‌شوند:

| فیلد | نوع | توضیح |
|---|---|---|
| `title`, `description` | string | مثل قبل |
| `projectId` | string \| "" | مثل قبل |
| `goalId` | string \| "" | جدید |
| `areaId` | string | همان `categoryId` (نام قدیمی در خواندن پذیرفته می‌شود) |
| `tags` | string[] | جدید |
| `startDate`, `dueDate` | `YYYY-MM-DD` \| "" | خالی = زمان‌بندی‌نشده |
| `dueTime` | `HH:mm` \| "" | مثل قبل |
| `durationMin` | number | مثل قبل |
| `priority` | `urgent` \| `high` \| `medium` \| `low` | مثل قبل |
| `status` | `todo` \| `in_progress` \| `paused` \| `done` \| `cancelled` | **منبع یگانه وضعیت** |
| `progress` | 0..100 | مثل قبل |
| `assignee` | string | مثل قبل |
| `notes` | string | یادداشت کوتاه روی وظیفه (حفظ نام قدیمی) |
| `subtasks` | `[{id, text, done}]` | مثل قبل |
| `dependsOn` | string[] | جدید؛ جایگزین `dependencyId` |
| `seriesId` | string \| "" | جدید؛ شناسه سری تکرار |
| `repeatRule` | `{freq: "daily"|"weekly"|"monthly"|"yearly", interval, byWeekday?: number[], endDate?: string, count?: number}` \| null | جدید؛ جایگزین `repeat` ساده |
| `reminderMin` | number | مثل قبل |
| `remindedFor` | string | جدید؛ کلید موعدی که یادآور برایش ارسال شده (جای `reminded` بولی) |
| `attachmentIds` | string[] | ارجاع به جدول Attachment |
| `inboxId` | string \| "" | اگر از Inbox ساخته شده |
| `completedAt` | ISO \| "" | مثل قبل |
| `archived` | bool | مثل قبل (برای سازگاری) |

**حذف فیلد تکراری:** `kanbanCol` حذف نمی‌شود، بلکه به‌عنوان تنظیم نمایشی اختیاری نگه داشته می‌شود؛ اما ستون کانبان از `status` مشتق می‌شود تا دو منبع حقیقت نباشد. نگاشت: `backlog`→(بدون وضعیت/زمان‌بندی‌نشده)، `todo`→`todo`، `in_progress`/`pending`/`review`→`in_progress` (یا فیلد `stage` جدید)، `completed`→`done`.

> تصمیم پیشنهادی برای مرحله ۲: ستون‌های کانبان به ۴ ستون «زمان‌بندی‌نشده، انجام‌نشده، در حال انجام، تکمیل‌شده» کاهش یابد و ستون‌های `pending` و `review` در ۱.۰ به `in_progress` نگاشت شوند. این تغییر در مرحله دوم با تأیید مالک محصول نهایی می‌شود.

### ۳.۳. Project

```
{ id, name, description, areaId, goalId, startDate, endDate, manager, members[], priority,
  status: "active"|"paused"|"completed"|"archived", budget, ...common }
```
`areaId` و `goalId` جدید هستند؛ بقیه مثل ۱.۰.

### ۳.۴. Goal (جدید)

```
{ id, title, description, areaId, type: "outcome"|"habit"|"project", targetValue?, unit?,
  startDate, targetDate, progressMode: "manual"|"fromTasks"|"fromProjects", status: "active"|"achieved"|"paused"|"dropped",
  ...common }
```

### ۳.۵. Idea (جدید)

```
{ id, title, body, areaId, priority?, status: "raw"|"exploring"|"converted"|"archived",
  convertedTo: { type: "task"|"project", id: string } | null, sourceNoteId?, ...common }
```
مهاجرت: هر Note با `type:'idea'` یک Idea می‌سازد (پیوند `sourceNoteId` به یادداشت اصلی).

### ۳.۶. Note

```
{ id, title, content, areaId, links: [{type: "task"|"project"|"goal"|"event"|"idea", id}],
  attachmentIds[], ...common }
```
مهاجرت: `linkedTaskId` و `linkedProjectId` به `links` تبدیل می‌شوند؛ فیلدهای قدیمی تا پایان دوره سازگاری خوانده می‌شوند.

### ۳.۷. Event (جدید)

```
{ id, title, description, areaId, projectId?, startAt, endAt, allDay: bool, location,
  attendees[], relatedTaskIds[], reminderMin, attachmentIds[], status: "scheduled"|"done"|"cancelled", ...common }
```
تاریخ‌ها به‌صورت ISO با منطقه زمانی دستگاه ذخیره می‌شوند و نمایش شمسی از آن‌ها مشتق می‌شود.

### ۳.۸. Habit و HabitEntry (جدید)

```
Habit      = { id, title, goalId?, areaId, schedule: {freq, interval, byWeekday, timesPerPeriod}, unit?,
               targetValue?, reminderTime?, status: "active"|"paused"|"archived", ...common }
HabitEntry = { id, habitId, date: "YYYY-MM-DD", done: bool, value?, note?, ...common }
```

### ۳.۹. Inbox Item (جدید)

```
{ id, rawText, kind: "unclassified"|"task"|"idea"|"note"|"event"|"habit",
  attachmentIds[], capturedAt, source: "fab"|"assistant"|"share"|"import",
  convertedTo: {type, id} | null, ...common }
```

### ۳.۱۰. Attachment (جدید)

```
{ id, ownerType, fileName, mimeType, size, storage: "local"|"server", localKey?, serverUrl?, checksum, ...common }
```
در نسخه آفلاین فایل در IndexedDB نگه داشته می‌شود (نه base64 داخل حالت) و فقط ارجاع در حالت می‌آید.

### ۳.۱۱. Assistant Memory (جدید)

```
MemoryItem = { id, category: "preference"|"working_hours"|"pattern"|"fact"|"consent",
  key, value, source: "user"|"inferred", confidence: 0..1, evidence?: [ids], editable: bool,
  createdAt, updatedAt, expiresAt? }
```
نمونه‌ها: «ساعت کاری من ۸ تا ۱۷ است»، «پنجشنبه‌ها کوتاه کار می‌کنم»، «کارهای عمیق را صبح دوست دارم»، «جلسه‌های تیم سه‌شنبه‌ها است».
هر اقدام خودکار دستیار (ساخت وظیفه، جابه‌جایی، تغییر اولویت) ابتدا پیشنهاد می‌شود و `consent` لازم دارد.

### ۳.۱۲. ChangeLog

```
{ id, entityType, entityId, action: "create"|"update"|"delete"|"restore"|"migrate"|"convert",
  before?: object, after?: object, at, by: "user"|"assistant"|"system", deviceId }
```

### ۳.۱۳. Notification (حفظ ۱.۰)

```
{ id, key, kind, type, title, body, taskId, createdAt, read }
```

### ۳.۱۴. Settings

همان تنظیمات ۱.۰، با این تفاوت‌ها:
- `openRouterKey` از تنظیمات کلاینت حذف و به سرور منتقل می‌شود (فاز ۴).
- `pinCode` به‌صورت هش با salt و فقط برای قفل محلی (فاز ۴ بررسی می‌شود).
- `dashboardOrder` با ویجت‌های جدید (`inbox`, `goals`, `habits`) سازگار می‌شود.

## ۴. نگاشت مهاجرت ۱.۰ ← ۲.۰ (خلاصه)

| داده ۱.۰ | مقصد ۲.۰ | قاعده |
|---|---|---|
| `ruznegar_data_<user>` | `{schemaVersion:2, data, uiState}` | حالت UI جدا می‌شود |
| `categories[]` | `areas[]` | افزودن `scope`، تغییر `categoryId` به `areaId` در ارجاع‌ها |
| `tasks[]` | `tasks[]` | افزودن فیلدهای جدید؛ `dependencyId`→`dependsOn:[id]`؛ `repeat`→`repeatRule`؛ `reminded`→`remindedFor` (یا حفظ بولی)؛ `kanbanCol` به‌عنوان `stage` نگه داشته می‌شود |
| `projects[]` | `projects[]` | افزودن `areaId`، `goalId: ""` |
| `notes[type='note']` | `notes[]` + `links[]` | تبدیل `linkedTaskId`/`linkedProjectId` |
| `notes[type='idea']` | `ideas[]` (و حفظ یادداشت) | با `sourceNoteId` |
| `settings`, `notifications`, `waterLog` | مثل قبل | بدون تغییر ساختاری |
| `my_planner_v1_state` (مهمان) | پروفایل پیش‌فرض مهمان | بدون تغییر مالکیت |

## ۵. قابلیت همگام‌سازی (پیش‌بینی برای فاز ۴)

- هر رکورد `updatedAt` و `revision` دارد ⇒ همگام‌سازی افزایشی: ارسال رکوردهای تغییرکرده از آخرین `syncCursor`.
- تعارض: نسخه با `revision` بزرگ‌تر برنده؛ اختلاف واقعی در صف «تعارض» به کاربر نشان داده می‌شود. برای متن‌ها (یادداشت/توضیح) ادغام سه‌طرفه در صورت امکان.
- حذف‌ها به‌صورت `deletedAt` (Tombstone) همگام می‌شوند.
- شناسه‌ها UUID هستند ⇒ ساخت رکورد آفلاین روی هر دستگاه بدون برخورد.
- `uiState` همگام نمی‌شود.

## ۶. نگاشت به PostgreSQL (فاز ۴)

- هر موجودیت ⇒ جدول با کلید اصلی `id uuid`.
- `dependsOn` ⇒ جدول پیوند `task_dependencies(task_id, depends_on_id)`.
- `links` یادداشت ⇒ جدول `note_links(note_id, target_type, target_id)`.
- `subtasks` ⇒ جدول `subtasks` (یا `jsonb` در فاز اول؛ برای گزارش‌گیری جدول بهتر است).
- `settings` و `uiState` ⇒ `jsonb` در جدول `user_settings`.
- `change_log` ⇒ جدول append-only.
- همه جدول‌ها `user_id` و `updated_at` دارند؛ ایندکس روی `(user_id, updated_at)` برای همگام‌سازی.
