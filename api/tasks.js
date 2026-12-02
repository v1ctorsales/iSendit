// POST /api/tasks  { type: list | get | createRegra | createObjeto | updateStatus | delete }
import { defineEndpoint } from '../server/http.js';
import { tasksActions } from '../server/actions/tasks.js';

export default defineEndpoint({ actions: tasksActions });
