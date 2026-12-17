The included script automates video processing. Simply drag and drop a `*-color_*.mp4` file onto the script icon. The script will automatically find an Alpha mask in the same folder with the matching filename prefix (`*-alpha_*.mp4`) and create a finished transparent `*-overlay.mov` file (ProRes 4444).

The timestamps in the color video and alpha mask filenames do not need to match. If multiple matching alpha mask files are present in the folder, the script uses the last matching file returned by the Windows `dir` command. It does not compare timestamps or select the closest match. To ensure the correct pair is used, leave only the intended alpha mask in the folder.

### How to use

1. **Prepare FFmpeg.** Before the first run, download FFmpeg Essentials for Windows and extract the archive. The script automatically searches for `ffmpeg.exe` next to itself, in the folder containing the source videos, and in the system `PATH`. For convenience, you can place `ffmpeg.exe` next to the `make-overlay.bat` script.

**Download FFmpeg Essentials for Windows:**  
[Download the latest FFmpeg Essentials build (.7z)](https://www.gyan.dev/ffmpeg/builds/ffmpeg-git-essentials.7z)

2. **Copy the source videos.** Transfer both files from your phone into the same folder. The filenames should follow this format: `song-color_timestamp.mp4` and `song-alpha_different_timestamp.mp4`. The timestamps at the end of the filenames may differ — this is normal.

3. **Start processing.** Drag and drop the `song-color_timestamp.mp4` file directly onto `make-overlay.bat`. The script will find an Alpha mask with the matching filename prefix. If multiple matching masks are found, leave only the one you need in the folder.

4. If you encounter a **`Permission denied` error**, create a new folder elsewhere on your drive and move the contents of the `bats` folder directly into it, including the scripts, `ffmpeg.exe`, and any required supporting files. Do not move the `bats` folder itself as a subfolder.

5. **Find the finished file.** Once processing is complete, a `song-overlay.mov` file will appear in the folder containing the source videos. This is a ProRes 4444 video with an alpha channel (transparency). The file may be quite large — this is normal. This is the file you should use in your video editor. If a file with the same name already exists, the script automatically creates a new filename (for example, `song-overlay-2.mov`) instead of overwriting the existing file.

### How to overlay the graphics onto your video

To overlay the finished `*-overlay.mov` file (ProRes 4444) on top of a video of your guitar performance, use a video editor on your computer that supports ProRes and alpha channels.

Below is an example using the free **VSDC Free Video Editor for Windows**. You can also use another video editor that supports importing ProRes 4444 files and preserving their transparency.

### Step-by-step guide for VSDC Free Video Editor

1. **Create a new project**
   - Open the program on your PC and click **"New Project"**.
   - Add two files to your project: the main video of your guitar performance and the finished `*-overlay.mov` file.
   - Drag your guitar performance video onto the main bottom track of the timeline.

2. **Overlay the chord graphics**
   - Drag `*-overlay.mov` onto a track directly above your main video (as the second layer).
   - Transparency should work automatically — there is no need to enable chroma key or any additional blending modes.

3. **Synchronize the audio and rhythm**
   - Select the `*-overlay.mov` clip on the timeline. In the Properties window on the right, scroll to the bottom and click **"Split to video and audio"**.
   - Align the audio waveform peaks (metronome clicks or count-in) from the graphics file with the audio of your guitar performance on the lower track.
   - Once synchronization is complete, delete the separate audio track extracted from `*-overlay.mov` so that the metronome or count-in is not included in the final video. Keep the video layer with the graphics.

4. **Export the finished video**
   - Select the **"Export Project"** tab at the top of the window.
   - Choose the appropriate video export profile in the lower panel.
   - Click the **"Export Project"** button to finish.

### Third-party software

This script requires **FFmpeg Essentials for Windows**, a third-party video processing tool.

Download: https://www.gyan.dev/ffmpeg/builds/

FFmpeg is not included in this project, stored in the repository, or distributed with the scripts. Users must download and install it themselves.

The script launches FFmpeg as a separate external program. The project does not use or modify FFmpeg's source code.