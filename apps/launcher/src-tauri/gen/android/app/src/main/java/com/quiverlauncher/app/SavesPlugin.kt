package com.quiverlauncher.app

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import android.provider.Settings
import androidx.activity.result.ActivityResult
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File

@InvokeArg
class TreeArgs {
  lateinit var uri: String
}

/** A folder the player picked and the copy of its saves Quiver keeps, with what counts as a save (saves.rs `tree_rules`). */
@InvokeArg
class MirrorArgs {
  lateinit var uri: String
  /** Quiver's own folder for the copy. */
  lateinit var dir: String
  /** Folders inside the picked one to look in, with / between names; empty for all of it. */
  var paths: Array<String> = arrayOf()
  /** Folder names never looked in, lower case. */
  var skipDirs: Array<String> = arrayOf()
  /** A folder whose lower-case name holds one of these is skipped too. */
  var skipDirsWith: Array<String> = arrayOf()
  var skipDirEnds: Array<String> = arrayOf()
  /** File extensions that are never saves, lower case, without the dot. */
  var skipTypes: Array<String> = arrayOf()
  /** A file whose lower-case name holds one of these isn't a save either. */
  var skipFilesWith: Array<String> = arrayOf()
  var maxFile: Long = 0
  var maxFiles: Int = 0
  var maxBytes: Long = 0
}

/**
 * Reaching an app's saves on Android, for save backups (android.rs calls it). Two ways, as Android allows no other:
 * all files access, for a folder in the device's shared storage that Quiver then reads like any folder; and a folder
 * the player picks in Android's file picker, which an app can offer for its own files. A picked folder is only
 * reachable through Android, so its save files are copied to a folder of Quiver's (`pull`) and back (`push`).
 */
@TauriPlugin
class SavesPlugin(private val activity: Activity) : Plugin(activity) {
  private val resolver get() = activity.contentResolver

  /** Whether Quiver may read the device's shared storage, and where that is. */
  @Command
  fun filesAccess(invoke: Invoke) {
    invoke.resolve(access())
  }

  /** Asks the player for it: Android's own switch on 11 and later, its question before that. */
  @Command
  fun askFilesAccess(invoke: Invoke) {
    if (granted()) return invoke.resolve(access())
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val own = Uri.parse("package:${activity.packageName}")
      val intent = Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, own)
      try {
        startActivityForResult(invoke, intent, "filesAnswered")
      } catch (e: Exception) {
        // Some devices only have the list of every app.
        startActivityForResult(invoke, Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION), "filesAnswered")
      }
    } else {
      // Its answer isn't waited for: the Saves tab asks again when it's next looked at.
      ActivityCompat.requestPermissions(activity, arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE, Manifest.permission.WRITE_EXTERNAL_STORAGE), 41)
      invoke.resolve(access())
    }
  }

  @ActivityCallback
  fun filesAnswered(invoke: Invoke, result: ActivityResult) {
    invoke.resolve(access())
  }

  /** Android's folder picker. The folder stays Quiver's to read and write until the player takes it back. */
  @Command
  fun pickTree(invoke: Invoke) {
    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
    try {
      startActivityForResult(invoke, intent, "treePicked")
    } catch (e: Exception) {
      invoke.reject("This device has no file picker to choose a folder with.")
    }
  }

  @ActivityCallback
  fun treePicked(invoke: Invoke, result: ActivityResult) {
    val uri = result.data?.data
    if (result.resultCode != Activity.RESULT_OK || uri == null) return invoke.reject("cancelled")
    try {
      resolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
      val top = DocumentsContract.buildDocumentUriUsingTree(uri, DocumentsContract.getTreeDocumentId(uri))
      invoke.resolve(JSObject().put("uri", uri.toString()).put("name", nameOf(top) ?: "").put("from", uri.authority ?: ""))
    } catch (e: Exception) {
      invoke.reject("Android didn't let Quiver keep using that folder: ${e.message}")
    }
  }

  /** Whether a picked folder is still Quiver's to use: the player can take it back, and uninstalling its app does. */
  @Command
  fun treeHeld(invoke: Invoke) {
    val uri = Uri.parse(invoke.parseArgs(TreeArgs::class.java).uri)
    invoke.resolve(JSObject().put("held", held(uri)))
  }

  /** Gives a picked folder back to Android. */
  @Command
  fun dropTree(invoke: Invoke) {
    val uri = Uri.parse(invoke.parseArgs(TreeArgs::class.java).uri)
    try {
      resolver.releasePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
    } catch (e: Exception) {
      // Not held any more.
    }
    invoke.resolve()
  }

  /**
   * Makes Quiver's copy the same as the picked folder's save files: new and changed ones copied in, ones no longer
   * there taken out. Stops with `tooBig` when there's more than saves add up to.
   */
  @Command
  fun pull(invoke: Invoke) {
    val args = invoke.parseArgs(MirrorArgs::class.java)
    Thread {
      try {
        val tree = Uri.parse(args.uri)
        if (!held(tree)) return@Thread invoke.reject(NOT_HELD)
        val there = try {
          listed(tree, args)
        } catch (e: TooBig) {
          return@Thread invoke.resolve(JSObject().put("tooBig", true))
        }
        val dir = File(args.dir)
        val seen = HashSet<String>()
        var bytes = 0L
        for (doc in there) {
          seen.add(doc.path)
          bytes += doc.size
          val file = File(dir, doc.path)
          // Android's time for it is kept on the copy, so one that hasn't changed isn't read again.
          if (file.isFile && file.length() == doc.size && doc.modified != 0L && file.lastModified() / 1000 == doc.modified / 1000) continue
          file.parentFile?.mkdirs()
          val part = File(file.path + ".quiver-tmp")
          (resolver.openInputStream(doc.uri) ?: throw Exception("Android didn't open ${doc.path}")).use { input ->
            part.outputStream().use { output -> input.copyTo(output) }
          }
          if (!part.renameTo(file)) {
            file.delete()
            if (!part.renameTo(file)) throw Exception("couldn't write ${doc.path}")
          }
          if (doc.modified != 0L) file.setLastModified(doc.modified)
        }
        if (dir.isDirectory) {
          dir.walkBottomUp().forEach { file ->
            if (file.isFile && file.relativeTo(dir).invariantSeparatorsPath !in seen) file.delete()
            else if (file.isDirectory && file != dir && file.list()?.isEmpty() == true) file.delete()
          }
        }
        invoke.resolve(JSObject().put("tooBig", false).put("files", there.size).put("bytes", bytes))
      } catch (e: Exception) {
        invoke.reject("Couldn't read this app's saves: ${e.message}")
      }
    }.start()
  }

  /**
   * Makes the picked folder's save files the same as Quiver's copy, after a backup was put back there: its files
   * written, and save files that aren't in it taken away. Files that aren't saves are never touched.
   */
  @Command
  fun push(invoke: Invoke) {
    val args = invoke.parseArgs(MirrorArgs::class.java)
    Thread {
      try {
        val tree = Uri.parse(args.uri)
        if (!held(tree)) return@Thread invoke.reject(NOT_HELD)
        val dir = File(args.dir)
        val there = try {
          listed(tree, args)
        } catch (e: TooBig) {
          return@Thread invoke.reject("That folder holds more than saves, so Quiver left it as it is.")
        }
        val here = HashMap<String, File>()
        if (dir.isDirectory) dir.walkTopDown().filter { it.isFile && !it.name.endsWith(".quiver-tmp") }.forEach { here[it.relativeTo(dir).invariantSeparatorsPath] = it }
        val byPath = there.associateBy { it.path }
        var written = 0
        for ((path, file) in here) {
          val doc = byPath[path]
          if (doc != null && doc.size == file.length() && doc.modified != 0L && doc.modified / 1000 == file.lastModified() / 1000) continue
          val target = doc?.uri ?: create(tree, path)
          (resolver.openOutputStream(target, "wt") ?: throw Exception("Android didn't open $path")).use { output ->
            file.inputStream().use { input -> input.copyTo(output) }
          }
          // The copy takes Android's new time for it, so the next look sees them as the same.
          modifiedOf(target)?.let { if (it != 0L) file.setLastModified(it) }
          written++
        }
        for (doc in there) {
          if (doc.path !in here) DocumentsContract.deleteDocument(resolver, doc.uri)
        }
        invoke.resolve(JSObject().put("written", written))
      } catch (e: Exception) {
        invoke.reject("Couldn't put the saves back: ${e.message}")
      }
    }.start()
  }

  private fun granted(): Boolean =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      Environment.isExternalStorageManager()
    } else {
      ContextCompat.checkSelfPermission(activity, Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
    }

  @Suppress("DEPRECATION")
  private fun access() = JSObject().put("granted", granted()).put("storage", Environment.getExternalStorageDirectory().absolutePath).put("device", deviceName())

  /** What the player called this device (Settings, About), or its model: a backup says where it was made. */
  private fun deviceName(): String {
    val named = try { Settings.Global.getString(resolver, "device_name") } catch (e: Exception) { null }
    return named?.trim()?.takeIf { it.isNotEmpty() } ?: Build.MODEL?.trim()?.takeIf { it.isNotEmpty() } ?: "Android"
  }

  private fun held(tree: Uri) = resolver.persistedUriPermissions.any { it.uri == tree && it.isReadPermission && it.isWritePermission }

  private fun nameOf(doc: Uri): String? =
    resolver.query(doc, arrayOf(Document.COLUMN_DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null }

  private fun modifiedOf(doc: Uri): Long? =
    resolver.query(doc, arrayOf(Document.COLUMN_LAST_MODIFIED), null, null, null)?.use { if (it.moveToFirst() && !it.isNull(0)) it.getLong(0) else null }

  private class Doc(val path: String, val uri: Uri, val size: Long, val modified: Long)

  private class Child(val id: String, val name: String, val folder: Boolean, val size: Long, val modified: Long)

  private class TooBig : Exception()

  private fun children(tree: Uri, id: String): List<Child> {
    val out = ArrayList<Child>()
    val columns = arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED)
    resolver.query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, id), columns, null, null, null)?.use {
      while (it.moveToNext()) {
        val name = it.getString(1) ?: continue
        out.add(Child(it.getString(0), name, it.getString(2) == Document.MIME_TYPE_DIR, if (it.isNull(3)) 0 else it.getLong(3), if (it.isNull(4)) 0 else it.getLong(4)))
      }
    }
    return out
  }

  /** A name Quiver would write on any system (saves.rs `valid_part`): nothing that's a path of its own. */
  private fun plain(name: String) = name.isNotEmpty() && name != "." && name != ".." && name.none { it == '/' || it == '\\' || it == ':' || it < ' ' }

  private fun skipped(folder: String, args: MirrorArgs): Boolean {
    val name = folder.lowercase()
    return name in args.skipDirs || args.skipDirsWith.any { it in name } || args.skipDirEnds.any { name.endsWith(it) }
  }

  private fun isSave(name: String, size: Long, args: MirrorArgs): Boolean {
    val type = name.substringAfterLast('.', "").lowercase()
    val lower = name.lowercase()
    return size <= args.maxFile && type !in args.skipTypes && args.skipFilesWith.none { it in lower } && !name.endsWith(".quiver-tmp")
  }

  /** The folder a path names inside the picked one; null when it isn't there. */
  private fun folderAt(tree: Uri, path: String): String? {
    var id = DocumentsContract.getTreeDocumentId(tree)
    for (part in path.split('/').filter { it.isNotEmpty() }) {
      id = children(tree, id).firstOrNull { it.folder && it.name == part }?.id ?: return null
    }
    return id
  }

  /** The save files of the picked folder, in the places asked for. */
  private fun listed(tree: Uri, args: MirrorArgs): List<Doc> {
    val out = ArrayList<Doc>()
    var looked = 0
    var bytes = 0L
    val starts = if (args.paths.isEmpty()) arrayOf("") else args.paths
    val done = HashSet<String>()
    for (start in starts) {
      val top = folderAt(tree, start) ?: continue
      val stack = ArrayDeque<Pair<String, String>>()
      stack.add(top to start.trim('/'))
      while (stack.isNotEmpty()) {
        val (id, prefix) = stack.removeLast()
        if (!done.add(prefix)) continue
        for (child in children(tree, id)) {
          looked++
          if (looked > args.maxFiles * 8) throw TooBig()
          if (!plain(child.name)) continue
          val path = if (prefix.isEmpty()) child.name else "$prefix/${child.name}"
          if (child.folder) {
            if (!skipped(child.name, args)) stack.add(child.id to path)
          } else if (isSave(child.name, child.size, args)) {
            bytes += child.size
            out.add(Doc(path, DocumentsContract.buildDocumentUriUsingTree(tree, child.id), child.size, child.modified))
            if (out.size > args.maxFiles || bytes > args.maxBytes) throw TooBig()
          }
        }
      }
    }
    return out
  }

  /** A new file at a path inside the picked folder, with the folders it needs. */
  private fun create(tree: Uri, path: String): Uri {
    val parts = path.split('/')
    var id = DocumentsContract.getTreeDocumentId(tree)
    for (part in parts.dropLast(1)) {
      id = children(tree, id).firstOrNull { it.folder && it.name == part }?.id
        ?: DocumentsContract.getDocumentId(
          DocumentsContract.createDocument(resolver, DocumentsContract.buildDocumentUriUsingTree(tree, id), Document.MIME_TYPE_DIR, part)
            ?: throw Exception("Android didn't make the folder $part")
        )
    }
    return DocumentsContract.createDocument(resolver, DocumentsContract.buildDocumentUriUsingTree(tree, id), "application/octet-stream", parts.last())
      ?: throw Exception("Android didn't make ${parts.last()}")
  }

  private companion object {
    const val NOT_HELD = "Android no longer lets Quiver use this app's save folder. Choose it again on the app's Saves tab."
  }
}
