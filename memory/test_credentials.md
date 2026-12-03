## Test Credentials

## Main User Account
- **Email**: peter@1691inc.com
- **Name**: Peter Moulton
- **User ID**: user_e6920b76e381
- **Auth**: Google OAuth (no password - Google sign-in only)

## Auth Method
- Google OAuth with JWT tokens
- Token stored in localStorage key: `ultradia-token`
- For automated tests: inject a JWT into localStorage BEFORE loading `/app`
  (use `page.add_init_script`), since Peter has no password.

## Generate fresh test JWT (HS256, 7-day TTL)
```
cd /app/backend && python -c "
import jwt, os
from datetime import datetime, timezone, timedelta
from dotenv import load_dotenv
load_dotenv()
print(jwt.encode({'user_id':'user_e6920b76e381','email':'peter@1691inc.com','exp':datetime.now(timezone.utc)+timedelta(days=7)}, os.environ['JWT_SECRET'], algorithm='HS256'))
"
```
Use this for any authed curl/test scenario. Tokens expire — re-generate as needed.
