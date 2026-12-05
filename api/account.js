// POST /api/account  { type: login | forgotPassword | validateResetToken | setNewPassword | me | regiao | updatePreferencias
//                      | listClientes | createCliente | updateCliente | resendConvite | deleteCliente
//                      | validateConvite | acceptConvite
//                      | listUsuarios | createUsuario | updateUsuario | resendConviteUsuario | deleteUsuario
//                      | updateMeusDados | changePassword | signup }
import { defineEndpoint } from '../server/http.js';
import { accountActions } from '../server/actions/account.js';

export default defineEndpoint({ actions: accountActions });
