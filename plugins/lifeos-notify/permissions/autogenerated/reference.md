## Default Permission

Android notification shade: read the notification state, ask for POST_NOTIFICATIONS, open the
system notification / exact-alarm settings, post the timer, the current task with the morning plan, agent and quick-capture
notifications, schedule task reminders, read and acknowledge actions taken in the shade, and
listen for the `action` signal. Outside Android `status` reports unsupported, `drain` returns
nothing and the other commands fail.

#### This default permission set includes the following:

- `allow-status`
- `allow-request-permission`
- `allow-open-settings`
- `allow-configure`
- `allow-timer`
- `allow-schedule`
- `allow-agent-reply`
- `allow-quick`
- `allow-checkin`
- `allow-reminders`
- `allow-widget`
- `allow-widget-pin`
- `allow-drain`
- `allow-ack`
- `allow-register-listener`
- `allow-remove-listener`

## Permission Table

<table>
<tr>
<th>Identifier</th>
<th>Description</th>
</tr>


<tr>
<td>

`lifeos-notify:allow-ack`

</td>
<td>

Enables the ack command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:deny-ack`

</td>
<td>

Denies the ack command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:allow-agent-reply`

</td>
<td>

Enables the agent_reply command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:deny-agent-reply`

</td>
<td>

Denies the agent_reply command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:allow-checkin`

</td>
<td>

Enables the checkin command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:deny-checkin`

</td>
<td>

Denies the checkin command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:allow-configure`

</td>
<td>

Enables the configure command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:deny-configure`

</td>
<td>

Denies the configure command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:allow-drain`

</td>
<td>

Enables the drain command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:deny-drain`

</td>
<td>

Denies the drain command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:allow-open-settings`

</td>
<td>

Enables the open_settings command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:deny-open-settings`

</td>
<td>

Denies the open_settings command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:allow-quick`

</td>
<td>

Enables the quick command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:deny-quick`

</td>
<td>

Denies the quick command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:allow-register-listener`

</td>
<td>

Enables the register_listener command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:deny-register-listener`

</td>
<td>

Denies the register_listener command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:allow-reminders`

</td>
<td>

Enables the reminders command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:deny-reminders`

</td>
<td>

Denies the reminders command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:allow-remove-listener`

</td>
<td>

Enables the remove_listener command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:deny-remove-listener`

</td>
<td>

Denies the remove_listener command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:allow-request-permission`

</td>
<td>

Enables the request_permission command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:deny-request-permission`

</td>
<td>

Denies the request_permission command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:allow-schedule`

</td>
<td>

Enables the schedule command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:deny-schedule`

</td>
<td>

Denies the schedule command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:allow-status`

</td>
<td>

Enables the status command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:deny-status`

</td>
<td>

Denies the status command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:allow-timer`

</td>
<td>

Enables the timer command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:deny-timer`

</td>
<td>

Denies the timer command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:allow-widget`

</td>
<td>

Enables the widget command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:deny-widget`

</td>
<td>

Denies the widget command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:allow-widget-pin`

</td>
<td>

Enables the widget_pin command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-notify:deny-widget-pin`

</td>
<td>

Denies the widget_pin command without any pre-configured scope.

</td>
</tr>
</table>
