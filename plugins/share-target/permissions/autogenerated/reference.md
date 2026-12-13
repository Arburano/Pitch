## Default Permission

Receive content shared from other apps on Android: take the pending share,
return to the source app, and listen for the `share-received` signal.
Outside Android `take` resolves `null` and `finish` does nothing.

#### This default permission set includes the following:

- `allow-take`
- `allow-finish`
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

`share-target:allow-finish`

</td>
<td>

Enables the finish command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`share-target:deny-finish`

</td>
<td>

Denies the finish command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`share-target:allow-register-listener`

</td>
<td>

Enables the register_listener command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`share-target:deny-register-listener`

</td>
<td>

Denies the register_listener command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`share-target:allow-remove-listener`

</td>
<td>

Enables the remove_listener command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`share-target:deny-remove-listener`

</td>
<td>

Denies the remove_listener command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`share-target:allow-take`

</td>
<td>

Enables the take command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`share-target:deny-take`

</td>
<td>

Denies the take command without any pre-configured scope.

</td>
</tr>
</table>
