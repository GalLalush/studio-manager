# הסטודיו

מערכת לקוחות, פרויקטים, עורכים, צלמים ותשלומים. אתר סטטי מעל Supabase.

- `index.html`, `app.js`, `style.css`: האתר. `config.js`: כתובת הפרויקט ב-Supabase והמפתח הציבורי שלו.
- `supabase/schema.sql`: הטבלאות, החישובים וההרשאות. רק המנהל ניגש לטבלאות. איש צוות מקבל את העבודות שלו דרך `my_work` ומעדכן דרך `my_update`.
- `supabase/functions/api/index.ts`: ניהול אנשי צוות וקישורי כניסה. מותקנת בלי `verify_jwt`, כי היא בודקת את הזהות בעצמה.

המאגר ציבורי: לא שומרים בו שמות, מחירים או פרטי לקוחות. הם נמצאים רק במסד הנתונים.

## מנהל ששכח סיסמה

מריצים ב-SQL Editor של Supabase, ופותחים את הכתובת שמתקבלת אחרי `כתובת-האתר/#invite=`:

```sql
with t as (select encode(extensions.gen_random_bytes(32), 'hex') as v),
     i as (insert into public.invites (token_hash, staff_id)
           select encode(extensions.digest(t.v, 'sha256'), 'hex'), s.id
           from t, public.staff s where s.is_admin)
select v from t;
```
