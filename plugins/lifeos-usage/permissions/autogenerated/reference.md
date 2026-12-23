## Default Permission

Android app usage (UsageStatsManager), read-only: whether the owner granted "Usage access", the
system screen where it is granted, foreground sessions of apps in a time range, and app icons.
Nothing leaves the device through this plugin. Outside Android `status` reports unsupported and
the other commands return empty results.

#### This default permission set includes the following:

- `allow-status`
- `allow-open-settings`
- `allow-sessions`
- `allow-icons`

## Permission Table

<table>
<tr>
<th>Identifier</th>
<th>Description</th>
</tr>


<tr>
<td>

`lifeos-usage:allow-icons`

</td>
<td>

Enables the icons command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-usage:deny-icons`

</td>
<td>

Denies the icons command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-usage:allow-open-settings`

</td>
<td>

Enables the open_settings command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-usage:deny-open-settings`

</td>
<td>

Denies the open_settings command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-usage:allow-sessions`

</td>
<td>

Enables the sessions command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-usage:deny-sessions`

</td>
<td>

Denies the sessions command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-usage:allow-status`

</td>
<td>

Enables the status command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-usage:deny-status`

</td>
<td>

Denies the status command without any pre-configured scope.

</td>
</tr>
</table>
