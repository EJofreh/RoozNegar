# معماری داده نسخه ۲.۰ — ROOZNEGAR 2.0

تاریخ: ۱۹ دسامبر ۲۰۲۶
مرحله: سوم (منطق داده و یکپارچگی اطلاعات)

## ۱. قالب ذخیره‌سازی (Envelope)

داده در همان کلید قبلی مرورگر ذخیره می‌شود (`my_planner_v1_state` برای مهمان و `ruznegar_data_<username>` برای هر کاربر). فقط قالب محتوا تغییر کرده است:

```json
{
  "schemaVersion": 2,
  "meta": { "deviceId": "dev_...", "exportedAt": "ISO", "appVersion": "2.0.0" },
  "data": { "...": "همه داده‌های دامنه" },
  "uiState": {
    "activeTab": "home", "taskSubTab": "list", "projectSubTab": "projects",
    "selectedProjectId": null, "calendarView": "month",
    "calendarCursorIso": "YYYY-MM-DD", "scopeFilter": "all"
  }
}
```

- `meta.deviceId` یک‌بار در کلید `ruznegar_device_id` ساخته می‌شود و در هر تغییر ثبت می‌شود.
- `uiState` وضعیت رابط کاربری را از داده دامنه جدا می‌کند.
- `hydrateEnvelope` هنگام بارگذاری، داده را با `normalizeV2` کامل می‌کند.

## ۲. موجودیت‌ها

| موجودیت | آرایه در `state` | توضیح |
|---|---|---|
| وظیفه | `tasks` | همان فیلدهای قبلی + `goalId`، `dependsOn[]`، `repeatRule`، `seriesId`، `generatedFromId`، `inboxId`، `archivedAt`، `legacyKanbanCol` |
| رویداد | `events` | موجودیت جدید و مستقل: `title`, `description`, `areaId/categoryId`, `projectId`, `date`, `dueTime`, `allDay`, `startAt`, `endAt`, `durationMin`, `location`, `attendees[]`, `relatedTaskIds[]`, `reminderMin`, `status` |
| هدف | `goals` | `title`, `description`, `areaId`, `type`, `targetDate`, `progressMode` (`manual` یا `fromTasks`)، `progress`, `status` (`active`/`achieved`) |
| عادت | `habits` | `title`, `areaId`, `goalId`, `schedule`, `status` |
| ثبت عادت | `habitEntries` | `habitId`, `date`, `done` |
| صندوق ورودی | `inbox` | `rawText`, `kind`, `attachmentIds[]`, `capturedAt`, `source`, `convertedTo` (`{type,id}` یا `null`) |
| پیوست | `attachments` | فراداده فایل‌ها: `id`, `ownerType`, `ownerId`, `fileName`, `mimeType`, `size`, `storage` (`local`/`inline`), `localKey`, `checksum` |
| تاریخچه تغییر | `changeLog` | `entityType`, `entityId`, `action`, `summary`, `at`, `by`, `deviceId`, `before`, `after` |

یادداشت‌ها و ایده‌ها همچنان در `notes` با `type: 'note' | 'idea'` می‌مانند. آرایه جدا برای ایده ساخته نشد تا داده قبلی دست‌نخورده بماند.

## ۳. شناسه و زمان‌ها

- رکوردهای جدید: `newId(prefix)` با `crypto.randomUUID` و پسوند جایگزین در صورت نبود آن.
- شناسه رکوردهای قدیمی تغییر نکرد تا پیوندها و ارجاع‌ها نشکنند.
- همه رکوردهای جدید `createdAt`، `updatedAt`، `revision` (شمارنده افزایشی) و `deletedAt` دارند.
- `touchRecord` در هر ویرایش `updatedAt` را تازه و `revision` را یک واحد زیاد می‌کند.
- `slimRecord` نسخه سبک برای ثبت `before` در تاریخچه می‌سازد (بدون داده‌های حجیم مثل `dataUrl`).

## ۴. وضعیت تک‌منبعی و کانبان مشتق

- `task.status` تنها منبع وضعیت است: `todo`, `in_progress`, `paused`, `done`, `cancelled`.
- ستون کانبان دیگر ذخیره نمی‌شود؛ با `kanbanColOf` محاسبه می‌شود:
  - `done` ← `completed`
  - `in_progress` یا `paused` ← `in_progress`
  - `todo` بدون تاریخ پایان/شروع ← `backlog` (زمان‌بندی‌نشده)
  - سایر `todo` ← `todo`
- جابه‌جایی کارت در کانبان مستقیماً `status` را تغییر می‌دهد (`dropKanban`).
- مقدار قدیمی `kanbanCol` در `legacyKanbanCol` نگه داشته می‌شود تا اطلاعات از بین نرود.

## ۵. حذف نرم، آرشیو و تاریخچه

- حذف، رکورد را پاک نمی‌کند: `deletedAt` پر می‌شود و برای وظیفه `archived = true` هم قرار می‌گیرد.
- همه نمایش‌ها، شمارش‌ها، جست‌وجو و گزارش‌ها رکوردهای `deletedAt`دار یا آرشیوی را کنار می‌گذارند.
- بازیابی از پنجره «آرشیو، بازیابی و تاریخچه» با `restoreArchived(type, id)` انجام می‌شود.
- `changeLog` هر عمل ایجاد/ویرایش/حذف/بازیابی/تبدیل/مهاجرت را ثبت می‌کند و حداکثر ۳۰۰ رکورد آخر را نگه می‌دارد.

## ۶. پیوست‌ها و حافظه

- محتوای پیوست‌ها در IndexedDB با پایگاه‌داده `ruznegar_attachments_v1` و انبار `files` ذخیره می‌شود (`attPut`, `attGet`, `attDelete`).
- اگر IndexedDB در دسترس نباشد، پیوست با `storage: 'inline'` و `dataUrl` داخل داده ذخیره می‌شود (رفتار جایگزین).
- در بارگذاری، `migrateLegacyAttachments()` پیوست‌های inline قدیمی را به IndexedDB منتقل و فقط فراداده را نگه می‌دارد.
- `saveState` وقتی `localStorage.setItem` خطا بدهد (مثلاً پر شدن حافظه)، نوار قرمز `#storageAlert` را با دکمه دریافت پشتیبان JSON نشان می‌دهد و پیام خطا را با صدای بلند گزارش نمی‌کند. پس از موفقیت بعدی، نوار پنهان می‌شود.

## ۷. تاریخ و تعطیلات

- `TODAY_ISO` با `let` تعریف شده و در `todayIso()` همیشه از تاریخ محلی دستگاه خوانده می‌شود.
- `updateHeaderClock` تغییر روز را تشخیص می‌دهد و `checkDayRollover` تاریخ را تازه و نما را بازرسمی می‌کند؛ رویدادهای `visibilitychange` و `focus` هم همین کار را می‌کنند.
- تعطیلات: `HOLIDAYS_1406` (۲۷ روز)، `HOLIDAYS_BY_YEAR`، و `FIXED_HOLIDAYS` (تعطیلات ثابت شمسی مثل نوروز و ۱۲ فروردین).
- برای سال‌هایی که جدول کامل ندارند، نمای سالانه تعطیلات ثابت را نشان می‌دهد (`getHolidayForIso`).
