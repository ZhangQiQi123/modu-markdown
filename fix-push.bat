@echo off
setlocal
cd /d "%~dp0"

echo ============================================
echo   �޸����ͣ�����ֿ���Ĵ��ļ����ؽ�
echo ============================================
echo.

echo [1/6] ���ݾ� .git ���ϼ�Ŀ¼����ɾ����
if exist ".git" move ".git" "..\.git-backup-%RANDOM%" >nul
if exist ".git" (
  echo.
  echo [����ֹ] �Ʋ��� .git��ͨ���Ǳ��༭���� GitHub Desktop ռ�á�
  echo ��ر� VS Code��GitHub Desktop��SourceTree ��������һ�α��ű���
  pause
  exit /b 1
)

echo [2/6] �Ѱ�װ���Ƶ� ..\��װ����ֻ�ƶ�����ɾ����
if not exist "..\��װ��" mkdir "..\��װ��"
if exist "v1.2.0\releases\latest\*.zip" move /y "v1.2.0\releases\latest\*.zip" "..\��װ��\" >nul
if exist "v1.2.0" rmdir /s /q "v1.2.0"
if exist "releases" rmdir /s /q "releases"
if exist "*.zip" move /y "*.zip" "..\��װ��\" >nul
if exist "*.exe" move /y "*.exe" "..\��װ��\" >nul

echo [3/6] ���� .gitignore
if not exist ".gitignore" type nul>".gitignore"
call :addignore "node_modules/"
call :addignore "dist/"
call :addignore "*.zip"
call :addignore "*.exe"
call :addignore "*.7z"
call :addignore "fix-push.bat"

echo [4/6] �ؽ��ֿⲢ�Լ�
git init -q
git add .
git ls-files | findstr /i ".zip .exe node_modules dist/" >nul
if not errorlevel 1 (
  echo.
  echo [����ֹ] Ŀ¼�ﻹ�в����ύ���ļ���
  git ls-files | findstr /i ".zip .exe node_modules dist/"
  echo.
  echo �����Щ�ļ��Ƶ���Ŀ¼���棬������һ�α��ű���
  pause
  exit /b 1
)
git commit -q -m "ī�� Markdown v1.2.0"
git branch -M main

echo [5/6] ��������Զ��
git remote remove origin >nul 2>&1
git remote remove github >nul 2>&1
git remote add origin https://gitee.com/ZhangQiQi666/modu-markdown.git
git remote add github https://github.com/ZhangQiQi123/modu-markdown.git

echo [6/6] ���ͣ�Gitee + GitHub��
git push -u origin main --force
if errorlevel 1 goto :failed
git push -u github main --force
if errorlevel 1 goto :failed

echo.
echo ȫ����ɡ�
echo ��һ������ GitHub ��ҳ Releases���½� v1.2.0���� ..\��װ�� ������� zip �Ͻ�������
pause
exit /b 0

:failed
echo.
echo ����ʧ�ܡ�GitHub ������λ��Ҫ�� Personal Access Token��ghp_ ��ͷ���������˺����롣
echo �����漸�б�����ͼ���ҡ�
pause
exit /b 1

:addignore
findstr /x /l /c:"%~1" ".gitignore" >nul 2>&1
if errorlevel 1 echo %~1>>".gitignore"
exit /b 0
