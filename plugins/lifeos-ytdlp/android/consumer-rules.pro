# Rules of the Flutter app (Share-Archive proguard-rules.pro).
# youtubedl-android: VideoInfo and friends are mapped by Jackson through reflection.
-keep class com.yausername.** { *; }
-keep class com.fasterxml.jackson.** { *; }
# The library unpacks Python and ffmpeg with commons-compress, whose ExtraFieldUtils creates
# zip extra-field classes by reflection: stripped, every call failed with NoClassDefFoundError.
-keep class org.apache.commons.compress.** { *; }
-keep class org.apache.commons.io.** { *; }
-dontwarn com.fasterxml.jackson.databind.**
-dontwarn org.apache.commons.compress.**
-dontwarn java.beans.**
-dontwarn org.w3c.dom.bootstrap.**
# Started from the merged manifest only by name.
-keep class app.lifeos.ytdlp.DownloadService { *; }
