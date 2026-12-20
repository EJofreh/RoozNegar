# نمودار ارتباط موجودیت‌ها — روزنگار ۲.۰

## ۱. نمودار وضعیت فعلی (نسخه ۱.۰)

```mermaid
erDiagram
    USER ||--o{ STATE : "دارد (کلید localStorage)"
    STATE ||--o{ PROJECT : "در خود دارد"
    STATE ||--o{ TASK : "در خود دارد"
    STATE ||--o{ NOTE : "در خود دارد"
    STATE ||--o{ CATEGORY : "در خود دارد"
    STATE ||--o{ NOTIFICATION : "در خود دارد"
    CATEGORY ||--o{ TASK : "categoryId"
    PROJECT ||--o{ TASK : "projectId"
    TASK ||--o| TASK : "dependencyId"
    TASK ||--o{ SUBTASK : "subtasks"
    NOTE }o--o| TASK : "linkedTaskId"
    NOTE }o--o| PROJECT : "linkedProjectId"
```

نمودار متنی وضعیت فعلی:

```
User (users_v1)
 └─ State (ruznegar_data_<username>)
     ├─ Settings ── openRouterKey, pinCode, dashboardOrder, ...
     ├─ Category[]  ←──┐
     ├─ Project[]   ←──┼── Task[] (categoryId, projectId, dependencyId→Task, subtasks[])
     ├─ Note[] ────────┘ (linkedTaskId, linkedProjectId, type: note|idea)
     ├─ Notification[], notifReadKeys[]
     └─ waterLog{}, waterGoal
```

**نکته:** «هدف»، «رویداد»، «عادت» و «صندوق ورودی» در نمودار فعلی وجود ندارند. «ایده» موجودیت مستقل نیست (`note.type`). «حوزه زندگی» همان `Category` است.

---

## ۲. نمودار هدف (نسخه ۲.۰)

```mermaid
erDiagram
    USER ||--o{ AREA : "دارد"
    USER ||--o{ PROJECT : "دارد"
    USER ||--o{ TASK : "دارد"
    USER ||--o{ GOAL : "دارد"
    USER ||--o{ IDEA : "دارد"
    USER ||--o{ NOTE : "دارد"
    USER ||--o{ EVENT : "دارد"
    USER ||--o{ HABIT : "دارد"
    USER ||--o{ INBOX_ITEM : "دارد"
    USER ||--o| ASSISTANT_MEMORY : "دارد"
    USER ||--o{ ATTACHMENT : "دارد"
    USER ||--o{ CHANGE_LOG : "دارد"

    AREA ||--o{ PROJECT : "areaId"
    AREA ||--o{ TASK : "areaId"
    AREA ||--o{ GOAL : "areaId"

    GOAL ||--o{ PROJECT : "goalId"
    GOAL ||--o{ TASK : "goalId"

    PROJECT ||--o{ TASK : "projectId"
    TASK ||--o{ SUBTASK : "subtasks"
    TASK }o--o{ TASK : "dependsOn[]"
    TASK ||--o{ TASK : "recurrenceId (سری تکرار)"
    TASK ||--o{ HABIT_ENTRY : "habitId"

    HABIT ||--o{ HABIT_ENTRY : "habitId"

    NOTE }o--o{ TASK : "links[]"
    NOTE }o--o{ PROJECT : "links[]"
    NOTE }o--o{ GOAL : "links[]"
    NOTE }o--o| IDEA : "promotedToIdeaId"
    IDEA }o--o| TASK : "convertedTaskId"
    IDEA }o--o| PROJECT : "convertedProjectId"

    EVENT }o--o{ TASK : "relatedTaskIds[]"
    EVENT }o--o| PROJECT : "projectId"

    INBOX_ITEM }o--o| TASK : "convertedTo"
    INBOX_ITEM }o--o| IDEA : "convertedTo"
    INBOX_ITEM }o--o| NOTE : "convertedTo"
    INBOX_ITEM }o--o| EVENT : "convertedTo"
    INBOX_ITEM }o--o| HABIT : "convertedTo"

    TASK }o--o{ ATTACHMENT : "attachmentIds[]"
    NOTE }o--o{ ATTACHMENT : "attachmentIds[]"
    EVENT }o--o{ ATTACHMENT : "attachmentIds[]"
    ASSISTANT_MEMORY ||--o{ MEMORY_ITEM : "items[]"
```

---

## ۳. جدول ارتباط‌ها و قواعد

| از | به | نوع | فیلد | قاعده |
|---|---|---|---|---|
| Task | Project | چند به یک، اختیاری | `projectId` | حذف پروژه ⇒ `projectId` وظایف خالی می‌شود (حذف آبشاری ممنوع) |
| Task | Goal | چند به یک، اختیاری | `goalId` | اگر پروژه هدف دارد و وظیفه `goalId` ندارد، هدف از پروژه به ارث می‌رسد (محاسبه‌شده) |
| Task | Area | چند به یک | `areaId` | جایگزین نام‌گذاری `categoryId`؛ در مهاجرت هر دو نام پشتیبانی می‌شود |
| Project | Goal | چند به یک، اختیاری | `goalId` | — |
| Task | Task | چند به چند | `dependsOn[]` | بدون حلقه؛ بدون اشاره به خود؛ حذف وظیفه ⇒ از آرایه‌ها پاک می‌شود |
| Task | Task (سری) | یک به چند | `seriesId` | هر نسخه تکرارشونده عضو یک سری است؛ `repeatRule` روی سری |
| Note | Task/Project/Goal | چند به چند | `links[{type,id}]` | حذف مقصد ⇒ پیوند بی‌اثر می‌شود (رکورد پیوند باقی می‌ماند تا در بازیابی برگردد) |
| Idea | Task/Project | یک به یک اختیاری | `convertedTaskId`, `convertedProjectId` | تبدیل، ایده را حذف نمی‌کند؛ علامت `converted` می‌خورد |
| InboxItem | هر موجودیت | یک به یک اختیاری | `convertedTo {type, id}` | آیتم تبدیل‌شده به آرشیو Inbox می‌رود |
| Event | Task | چند به چند | `relatedTaskIds[]` | — |
| Attachment | Task/Note/Event | چند به چند | `attachmentIds[]` | فایل در جدول جدا؛ در ۱.۰ به‌صورت base64 داخل حالت است |
| MemoryItem | User | چند به یک | `userId` | `source` صریح یا استنباطی؛ قابل حذف توسط کاربر |

---

## ۴. تفاوت‌های کلیدی نسبت به ۱.۰

| مورد | ۱.۰ | ۲.۰ |
|---|---|---|
| هدف | ندارد | موجودیت مستقل `Goal` |
| ایده | `note.type = 'idea'` | موجودیت مستقل `Idea` با مسیر تبدیل (در مهاجرت، یادداشت‌های `type:'idea'` به ایده تبدیل می‌شوند و نسخه اصلی حفظ می‌شود) |
| رویداد | ندارد (جلسه = وظیفه) | موجودیت مستقل `Event` |
| عادت | ندارد (تکرار وظیفه) | موجودیت مستقل `Habit` + `HabitEntry`؛ وظایف تکرارشونده فعلی حفظ می‌شوند |
| حوزه | `Category` بدون تفکیک شخصی/کاری | `Area` با `scope` |
| وضعیت رابط | داخل `state` | جدا از داده دامنه (`uiState`) تا پشتیبان و همگام‌سازی تمیز باشد |
| پیوست | base64 داخل وظیفه | رکورد `Attachment` جدا |
| تاریخچه | ندارد | `ChangeLog` + `updatedAt` روی هر موجودیت |
