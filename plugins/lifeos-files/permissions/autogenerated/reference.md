## Default Permission

Android shared LifeOS folder (Storage Access Framework): list the folders this app may use,
open the system folder picker and keep the grant, give a grant back, and read / write / rename /
remove / create / stat text files and folders inside a granted folder only (paths are relative to
it; `..` is refused). Outside Android `status` reports unsupported and the other commands fail.

#### This default permission set includes the following:

- `allow-status`
- `allow-pick`
- `allow-release`
- `allow-list`
- `allow-read`
- `allow-write`
- `allow-rename`
- `allow-remove`
- `allow-mkdir`
- `allow-stat`

## Permission Table

<table>
<tr>
<th>Identifier</th>
<th>Description</th>
</tr>


<tr>
<td>

`lifeos-files:allow-list`

</td>
<td>

Enables the list command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-files:deny-list`

</td>
<td>

Denies the list command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-files:allow-mkdir`

</td>
<td>

Enables the mkdir command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-files:deny-mkdir`

</td>
<td>

Denies the mkdir command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-files:allow-pick`

</td>
<td>

Enables the pick command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-files:deny-pick`

</td>
<td>

Denies the pick command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-files:allow-read`

</td>
<td>

Enables the read command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-files:deny-read`

</td>
<td>

Denies the read command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-files:allow-release`

</td>
<td>

Enables the release command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-files:deny-release`

</td>
<td>

Denies the release command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-files:allow-remove`

</td>
<td>

Enables the remove command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-files:deny-remove`

</td>
<td>

Denies the remove command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-files:allow-rename`

</td>
<td>

Enables the rename command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-files:deny-rename`

</td>
<td>

Denies the rename command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-files:allow-stat`

</td>
<td>

Enables the stat command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-files:deny-stat`

</td>
<td>

Denies the stat command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-files:allow-status`

</td>
<td>

Enables the status command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-files:deny-status`

</td>
<td>

Denies the status command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-files:allow-write`

</td>
<td>

Enables the write command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`lifeos-files:deny-write`

</td>
<td>

Denies the write command without any pre-configured scope.

</td>
</tr>
</table>
