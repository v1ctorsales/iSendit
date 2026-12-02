// POST /api/account  { type: login | forgotPassword | validateResetToken | setNewPassword | me }
import { defineEndpoint } from '../server/http.js';
import { accountActions } from '../server/actions/account.js';

export default defineEndpoint({ actions: accountActions });
