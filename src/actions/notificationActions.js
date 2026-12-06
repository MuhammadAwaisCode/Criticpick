'use server';

import { createClient } from '@/lib/supabase/server';

async function getSession(providedUserId) {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user?.id || (providedUserId != null &&
      !['CURRENT_USER_ID', 'null', 'undefined', '', user.id].includes(providedUserId))) {
    throw new Error('User not authenticated');
  }
  return { supabase, userId: user.id };
}

export async function fetchNotifications(userId) {
  try {
    const session = await getSession(userId);
    const { data, error } = await session.supabase.from('notifications')
      .select('id, title, message, type, is_read, created_at')
      .eq('user_id', session.userId).order('created_at', { ascending: false });
    if (error || !Array.isArray(data)) throw new Error('Notification query failed');
    return {
      success: true,
      data: data.map(n => ({
        id: n.id,
        title: n.title,
        message: n.message,
        type: n.type || 'system',
        read: n.is_read === true,
        time: n.created_at && Number.isFinite(Date.parse(n.created_at))
          ? new Date(n.created_at).toLocaleString('en-US', {
              month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Karachi'
            }) : ''
      }))
    };
  } catch {
    return { success: false, error: 'Failed to load notifications.' };
  }
}

async function mutateNotifications(providedUserId, operation, notificationId) {
  try {
    const { supabase, userId } = await getSession(providedUserId);
    const single = operation === 'read' || operation === 'delete';
    if (single && !(
      (typeof notificationId === 'string' && notificationId.trim() && notificationId.length <= 128) ||
      (Number.isSafeInteger(notificationId) && notificationId >= 0)
    )) {
      return { success: false, error: 'Invalid notification ID.' };
    }
    const table = supabase.from('notifications');
    let query = (operation === 'read' || operation === 'readAll'
      ? table.update({ is_read: true }) : table.delete()).eq('user_id', userId);
    if (single) query = query.eq('id', notificationId);
    if (operation === 'readAll') query = query.eq('is_read', false);
    if (single) {
      const { data, error } = await query.select('id').single();
      if (error || data?.id == null || String(data.id) !== String(notificationId)) throw new Error('Notification not changed');
    } else {
      // Bulk actions are idempotent; no matching rows is a valid no-op.
      const { error } = await query;
      if (error) throw error;
    }
    return { success: true };
  } catch {
    return { success: false, error: 'Failed to update notifications.' };
  }
}

export async function markNotificationReadAction(notificationId, userId) {
  return mutateNotifications(userId, 'read', notificationId);
}

export async function markAllNotificationsReadAction(userId) {
  return mutateNotifications(userId, 'readAll');
}

export async function deleteNotificationAction(notificationId, userId) {
  return mutateNotifications(userId, 'delete', notificationId);
}

export async function clearAllNotificationsAction(userId) {
  return mutateNotifications(userId, 'clear');
}
