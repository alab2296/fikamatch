# 19 - Swipe endpoint

`POST /swipes` records a like or a pass.

1. Send `{ "targetId": "...", "direction": "like" }` (or `"pass"`) with a sign-in.
2. The first swipe on someone answers 201. Sending it again answers 200 and changes nothing, even if the direction differs. That makes retries on a bad connection safe.
3. You cannot swipe yourself.
4. Both people need a profile and must not be banned. Unknown, banned and blocked people all give the same 404, so nobody can find out they were blocked.
5. The reply never says whether the other person liked you. Matching is the next step.
