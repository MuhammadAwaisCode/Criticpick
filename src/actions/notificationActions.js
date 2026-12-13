
'use server';

import { createClient } from '@/lib/supabase/server';
import { diagnose } from '@/lib/vendor-operation-diagnostic';

async function getSession(providedUserId) {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();

  if (
    error ||
    !user?.id ||
    (providedUserId != null &&
      !['CURRENT_USER_ID', user.id].includes(providedUserId))
  ) {
    diagnose('notifications.session', error, 'unauthorized');
    throw new Error('User not authenticated');
  }

  return { supabase, userId: user.id };
}

export async function fetchNotifications(userId, cursor = null) {
  try {
    const session = await getSession(userId);
    const pageSize = 50;

    const history = () => {
      let query = session.supabase
        .from('notifications')
        .select('id,title,message,is_read,created_at')
        .eq('user_id', session.userId)
        .order('created_at', {
          ascending: false,
          nullsFirst: false
        })
        .order('id', { ascending: false })
        .limit(pageSize + 1);

      if (cursor !== null) {
        const id = String(cursor.id);

        if (
          !/^(?:[0-9]{1,20}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(id)
        ) {
          throw new Error('Invalid notification cursor');
        }

        if (cursor.created_at === null) {
          query = query.is('created_at', null).lt('id', id);
        } else {
          const time = cursor.created_at;

          if (
            typeof time !== 'string' ||
            !/^\d{4}-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:\d\d)$/.test(time) ||
            !Number.isFinite(Date.parse(time))
          ) {
            throw new Error('Invalid notification cursor time');
          }

          query = query.or(
            'created_at.lt.' + time +
            ',and(created_at.eq.' + time +
            ',id.lt.' + id +
            '),created_at.is.null'
          );
        }
      }

      return query;
    };

    const [page, unread] = await Promise.all([
      history(),
      session.supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', session.userId)
        .eq('is_read', false),
    ]);

    if (page.error) {
      diagnose('notifications.list', page.error, 'database');
    }

    if (unread.error) {
      diagnose('notifications.unread', unread.error, 'database');
    }

    if (page.error || !Array.isArray(page.data)) {
      return {
        success: false,
        error: 'Notification history query failed.'
      };
    }

    if (unread.error) {
      return {
        success: false,
        error: 'Unread notification query failed.'
      };
    }

    const empty = page.data.length === 0 && cursor === null;
    const count = unread.count ?? (empty ? 0 : null);

    if (!Number.isSafeInteger(count) || count < 0) {
      throw new Error('Invalid unread notification count');
    }

    const last = page.data[pageSize - 1];

    return {
      success: true,
      unreadCount: count,

      next: page.data.length > pageSize
        ? {
            id: last.id,
            created_at: last.created_at
          }
        : null,

      hasMore: page.data.length > pageSize,

      data: page.data.slice(0, pageSize).map(n => ({
        id: n.id,
        title: n.title,
        message: n.message,
        type: 'system',
        read: n.is_read !== false,

        time: n.created_at &&
          Number.isFinite(Date.parse(n.created_at))
          ? new Date(n.created_at).toLocaleString('en-US', {
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
              timeZone: 'Asia/Karachi'
            })
          : ''
      }))
    };

  } catch (error) {
    diagnose('notifications.load', error, 'session_or_contract');

    return {
      success: false,
      error: 'Failed to load notifications.'
    };
  }
}

async function mutateNotifications(
  providedUserId,
  operation,
  notificationId
) {
  try {
    const { supabase, userId } = await getSession(providedUserId);

    if (operation === 'delete' || operation === 'clear') {
      return {
        success: false,
        error: 'Notification deletion is unavailable.'
      };
    }

    const single = operation === 'read';

    if (
      single &&
      !(
        (
          typeof notificationId === 'string' &&
          notificationId.trim() &&
          notificationId.length <= 128
        ) ||
        (
          Number.isSafeInteger(notificationId) &&
          notificationId >= 0
        )
      )
    ) {
      return {
        success: false,
        error: 'Invalid notification ID.'
      };
    }

    const table = supabase.from('notifications');

    let query = table
      .update({ is_read: true })
      .eq('user_id', userId);

    if (single) {
      query = query.eq('id', notificationId);
    }

    if (operation === 'readAll') {
      query = query.eq('is_read', false);
    }

    if (single) {
      const { data, error } = await query
        .select('id,is_read')
        .single();

      if (
        error ||
        data?.is_read !== true ||
        data.id == null ||
        String(data.id) !== String(notificationId)
      ) {
        throw new Error('Notification not changed');
      }
    } else {
      // Bulk actions are idempotent.
      // No matching rows is a valid no-op.
      const { error } = await query;

      if (error) {
        throw error;
      }
    }

    return { success: true };

  } catch {
    return {
      success: false,
      error: 'Failed to update notifications.'
    };
  }
}

export async function markNotificationReadAction(
  notificationId,
  userId
) {
  return mutateNotifications(userId, 'read', notificationId);
}

export async function markAllNotificationsReadAction(userId) {
  return mutateNotifications(userId, 'readAll');
}

export async function deleteNotificationAction(
  notificationId,
  userId
) {
  return mutateNotifications(userId, 'delete', notificationId);
}

export async function clearAllNotificationsAction(userId) {
  return mutateNotifications(userId, 'clear');
}
