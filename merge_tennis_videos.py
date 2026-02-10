#!/usr/bin/env python3
"""
Merge all MP4 videos in each tennis shot folder into a single video file.
Output format matches clipped_video_web.mp4 for web compatibility.
"""

import os
import subprocess
import glob
from pathlib import Path

# Base directory
BASE_DIR = Path("Tennis Shot Side-View and Top-View Data Set for Player Analysis in Tennis")

# Reference video settings (from clipped_video_web.mp4)
REF_CODEC = "h264"
REF_WIDTH = 1280
REF_HEIGHT = 720
REF_FPS = 30

def get_video_info(video_path):
    """Get video codec, resolution, and fps using ffprobe."""
    try:
        cmd = [
            "ffprobe", "-v", "error",
            "-select_streams", "v:0",
            "-show_entries", "stream=codec_name,width,height,r_frame_rate",
            "-of", "default=noprint_wrappers=1",
            str(video_path)
        ]
        result = subprocess.run(cmd, capture_output=True, text=True, check=True)
        info = {}
        for line in result.stdout.strip().split('\n'):
            if '=' in line:
                key, value = line.split('=', 1)
                info[key] = value
        return info
    except Exception as e:
        print(f"  Warning: Could not probe {video_path}: {e}")
        return None

def merge_videos_in_folder(folder_path, output_name):
    """Merge all MP4 files in a folder into a single video."""
    folder = Path(folder_path)
    if not folder.exists():
        print(f"  Folder not found: {folder_path}")
        return False
    
    # Find all MP4 files and sort them
    video_files = sorted(folder.glob("*.mp4"))
    if not video_files:
        print(f"  No MP4 files found in {folder_path}")
        return False
    
    print(f"  Found {len(video_files)} video files")
    
    # Create a temporary file list for ffmpeg concat
    concat_file = folder / "concat_list.txt"
    try:
        with open(concat_file, 'w') as f:
            for video in video_files:
                # Escape single quotes and use absolute path
                abs_path = video.resolve()
                f.write(f"file '{abs_path}'\n")
        
        # Output file path
        output_path = folder / output_name
        
        # FFmpeg command to merge videos and re-encode for web compatibility
        # Key settings:
        # - Keyframes every second (gop_size = fps) for seeking
        # - Faststart flag for web streaming
        # - H.264 codec with web-compatible settings
        cmd = [
            "ffmpeg", "-y",  # Overwrite output file
            "-f", "concat",
            "-safe", "0",
            "-i", str(concat_file),
            "-c:v", "libx264",
            "-preset", "medium",
            "-crf", "23",  # Good quality
            "-g", str(REF_FPS),  # Keyframe every second (gop_size = fps)
            "-keyint_min", str(REF_FPS),  # Minimum keyframe interval
            "-sc_threshold", "0",  # Disable scene change detection for consistent keyframes
            "-pix_fmt", "yuv420p",  # Web-compatible pixel format
            "-movflags", "+faststart",  # Faststart for web streaming
            "-c:a", "aac",
            "-b:a", "128k",
            "-ar", "44100",
            str(output_path)
        ]
        
        print(f"  Merging videos into {output_name}...")
        print(f"  This may take a while for {len(video_files)} videos...")
        
        result = subprocess.run(cmd, capture_output=True, text=True)
        
        if result.returncode == 0:
            print(f"  ✓ Successfully created {output_name}")
            # Verify the output
            info = get_video_info(output_path)
            if info:
                print(f"    Codec: {info.get('codec_name', 'unknown')}")
                print(f"    Resolution: {info.get('width', 'unknown')}x{info.get('height', 'unknown')}")
                print(f"    FPS: {info.get('r_frame_rate', 'unknown')}")
            return True
        else:
            print(f"  ✗ Error merging videos:")
            print(result.stderr)
            return False
            
    except Exception as e:
        print(f"  ✗ Error: {e}")
        return False
    finally:
        # Clean up concat file
        if concat_file.exists():
            concat_file.unlink()

def main():
    """Process all tennis shot folders."""
    if not BASE_DIR.exists():
        print(f"Error: Base directory not found: {BASE_DIR}")
        return
    
    # Define all folders to process
    folders_to_process = [
        # Indoor Field
        ("Indoor Field/Cross-court Shot/Side-View", "merged_sideview.mp4"),
        ("Indoor Field/Cross-court Shot/Top-View", "merged_topview.mp4"),
        ("Indoor Field/Straight Shot/Side-View", "merged_sideview.mp4"),
        ("Indoor Field/Straight Shot/Top-View", "merged_topview.mp4"),
        # Outdoor Field
        ("Outdoor Field/Cross-court Shot/Side-View", "merged_sideview.mp4"),
        ("Outdoor Field/Cross-court Shot/Top-View", "merged_topview.mp4"),
        ("Outdoor Field/Straight Shot/Side-View", "merged_sideview.mp4"),
        ("Outdoor Field/Straight Shot/Top-View", "merged_topview.mp4"),
    ]
    
    print("=" * 70)
    print("Tennis Video Merger")
    print("=" * 70)
    print(f"Reference format: {REF_CODEC}, {REF_WIDTH}x{REF_HEIGHT}, {REF_FPS} fps")
    print(f"Output: Web-compatible MP4 with keyframes every second")
    print("=" * 70)
    print()
    
    success_count = 0
    total_count = len(folders_to_process)
    
    for folder_path, output_name in folders_to_process:
        full_path = BASE_DIR / folder_path
        print(f"Processing: {folder_path}")
        print(f"  Output: {output_name}")
        
        if merge_videos_in_folder(full_path, output_name):
            success_count += 1
        
        print()
    
    print("=" * 70)
    print(f"Completed: {success_count}/{total_count} folders processed successfully")
    print("=" * 70)

if __name__ == "__main__":
    main()
