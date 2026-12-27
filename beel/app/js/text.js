import { getLocale } from "./core.js";

// The same wording as Beel/Localizable.xcstrings.
const spanish = {
  "%@ left": "Faltan %@", "%@ over": "Sobran %@", "%@ paid %@": "%@ pagó %@", "%@ paid you": "%@ te pagó", "Add by name": "Agregar por nombre",
  "Add expense": "Agregar gasto", "All settled up": "Todos a mano", "Amount": "Monto", "By amount": "Por monto", "By percentage": "Por porcentaje",
  "Can't reach iCloud": "No se pudo conectar con iCloud", "Cancel": "Cancelar", "Back": "Atrás", "Close": "Cerrar", "Copied": "Copiado", "Create": "Crear", "Currency": "Moneda", "Date": "Fecha",
  "Delete expense": "Eliminar gasto", "Delete group": "Eliminar grupo", "Delete payment": "Eliminar pago", "Delete this expense?": "¿Eliminar este gasto?", "Delete this payment?": "¿Eliminar este pago?",
  "Delete this group for everyone?": "¿Eliminar este grupo para todos?", "Done": "Listo", "Evenly": "Partes iguales", "Expense": "Gasto", "Group": "Grupo", "Groups": "Grupos",
  "Has photos": "Tiene fotos", "Hasn't joined": "Aún no se une", "Help": "Ayuda", "Icon": "Ícono", "Invite": "Invitar", "Join": "Unirme", "Join with a link": "Unirme con un enlace",
  "Light mode": "Modo claro", "Dark mode": "Modo oscuro", "Repeat": "Repetir", "Never": "Nunca", "Every week": "Cada semana", "Every 2 weeks": "Cada 2 semanas", "Every month": "Cada mes", "Every year": "Cada año", "Repeats": "Se repite", "Fewer payments": "Menos pagos", "Leave group": "Salir del grupo", "Leave this group?": "¿Salir de este grupo?", "More": "Más", "Name": "Nombre", "New group": "Nuevo grupo", "No groups yet": "Aún no hay grupos",
  "Open in the app": "Abrir en la app", "Paid by": "Pagó", "Paste the invite link": "Pega el enlace de invitación", "People": "Personas", "Photo": "Foto", "Privacy": "Privacidad", "Remove": "Quitar", "Save": "Guardar", "Search": "Buscar", "Nothing found": "Sin resultados", "Settle up": "Saldar", "Settled up": "En paz",
  "Sign in again to keep going": "Vuelve a iniciar sesión para continuar", "Sign in": "Iniciar sesión", "Sign out": "Cerrar sesión", "Some changes weren't saved": "Algunos cambios no se guardaron", "Someone else": "Otra persona", "Split": "División", "Start": "Empezar",
  "That link didn't work": "Ese enlace no funcionó", "This group is gone": "Este grupo ya no existe", "View": "Vista", "What was it?": "¿Qué fue?", "Which one is you?": "¿Quién eres tú?", "You": "Tú", "You owe": "Debes",
  "You paid %@": "Pagaste %@", "You paid to %@": "Le pagaste a %@", "You're owed": "Te deben", "Your balance": "Tu saldo", "Your name": "Tu nombre",
  "iCloud storage is full": "El almacenamiento de iCloud está lleno",
};

export const isSpanish = () => getLocale().toLowerCase().startsWith("es");

export function t(key, ...values) {
  const pattern = (isSpanish() && spanish[key]) || key;
  return pattern.replace(/%@/g, () => values.shift());
}
